import type { ApiClient } from './api-client.ts';

export interface SseEvent {
  id: string | null;
  event: string;
  data: string;
  parsedData: unknown;
  retry: number | null;
}

export interface ParsedSseResult {
  events: SseEvent[];
  remainder: string;
  lastEventId: string | null;
}

export function parseSseChunk(
  chunk: string,
  previousRemainder = '',
  initialLastEventId: string | null = null,
): ParsedSseResult {
  const combined = (previousRemainder + chunk).replace(/\r\n/g, '\n');
  const blocks = combined.split('\n\n');
  const remainder = blocks.pop() ?? '';

  const events: SseEvent[] = [];
  let lastEventId = initialLastEventId;

  for (const block of blocks) {
    if (!block.trim()) {
      continue;
    }

    let id: string | null = null;
    let event = 'message';
    const dataLines: string[] = [];
    let retry: number | null = null;

    for (const line of block.split('\n')) {
      if (line.startsWith(':')) {
        // SSE heartbeat / comment line
        continue;
      }
      const colonIdx = line.indexOf(':');
      const field = colonIdx === -1 ? line : line.slice(0, colonIdx);
      let value = colonIdx === -1 ? '' : line.slice(colonIdx + 1);
      if (value.startsWith(' ')) {
        value = value.slice(1);
      }

      if (field === 'id') {
        id = value;
        lastEventId = value;
      } else if (field === 'event') {
        event = value || 'message';
      } else if (field === 'data') {
        dataLines.push(value);
      } else if (field === 'retry') {
        const parsedRetry = Number.parseInt(value, 10);
        if (Number.isFinite(parsedRetry)) {
          retry = parsedRetry;
        }
      }
    }

    if (dataLines.length === 0) {
      continue;
    }

    const data = dataLines.join('\n');
    let parsedData: unknown = data;
    if (data.trim().startsWith('{') || data.trim().startsWith('[')) {
      try {
        parsedData = JSON.parse(data);
      } catch {
        parsedData = data;
      }
    }

    events.push({
      id,
      event,
      data,
      parsedData,
      retry,
    });
  }

  return {
    events,
    remainder,
    lastEventId,
  };
}

export class SseDeduplicator {
  private maxSize: number;
  private seenQueue: string[] = [];
  private seenSet: Set<string> = new Set();
  private lastEventId: string | null = null;

  constructor(maxSize = 5000) {
    this.maxSize = Math.max(1, maxSize);
  }

  accept(evt: SseEvent): boolean {
    if (evt.id !== null && evt.id !== '') {
      this.lastEventId = evt.id;
    }

    const dedupId = this.extractDedupId(evt);
    if (!dedupId) {
      return true;
    }

    if (this.seenSet.has(dedupId)) {
      return false;
    }

    this.seenSet.add(dedupId);
    this.seenQueue.push(dedupId);

    while (this.seenQueue.length > this.maxSize) {
      const oldest = this.seenQueue.shift();
      if (oldest !== undefined) {
        this.seenSet.delete(oldest);
      }
    }

    return true;
  }

  private extractDedupId(evt: SseEvent): string | null {
    if (
      typeof evt.parsedData === 'object' &&
      evt.parsedData !== null &&
      !Array.isArray(evt.parsedData)
    ) {
      const rec = evt.parsedData as Record<string, unknown>;
      const candidate = rec['eventId'] ?? rec['event_id'];
      if (typeof candidate === 'string' && candidate.length > 0) {
        return candidate;
      }
    }
    return evt.id;
  }

  getLastEventId(): string | null {
    return this.lastEventId;
  }

  size(): number {
    return this.seenSet.size;
  }
}

export interface CollectSseOptions {
  path?: string;
  timeoutMs?: number;
  maxEvents?: number;
  lastEventId?: string | null;
  stopWhen?: (events: SseEvent[]) => boolean;
}

export interface CollectSseResult {
  status: number;
  contentType: string;
  events: SseEvent[];
  lastEventId: string | null;
}

export async function collectSseEvents(
  client: ApiClient,
  options?: CollectSseOptions,
): Promise<CollectSseResult> {
  const path = options?.path ?? '/api/v1/stream/events';
  const timeoutMs = options?.timeoutMs ?? 8000;
  const maxEvents = options?.maxEvents ?? 50;

  const headers: Record<string, string> = {
    Accept: 'text/event-stream',
  };
  const token = client.getBearerToken();
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  const cookie = client.getCookieHeader();
  if (cookie) {
    headers['Cookie'] = cookie;
  }
  if (options?.lastEventId) {
    headers['Last-Event-ID'] = options.lastEventId;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const url = `${client.getBaseUrl()}${path.startsWith('/') ? path : `/${path}`}`;

  const events: SseEvent[] = [];
  let lastEventId = options?.lastEventId ?? null;
  let status = 0;
  let contentType = '';

  try {
    const res = await fetch(url, {
      method: 'GET',
      headers,
      signal: controller.signal,
    });
    status = res.status;
    contentType = res.headers.get('content-type') ?? '';

    if (!res.ok || !res.body) {
      return { status, contentType, events, lastEventId };
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let remainder = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) {
        break;
      }
      const chunk = decoder.decode(value, { stream: true });
      const parsed = parseSseChunk(chunk, remainder, lastEventId);
      remainder = parsed.remainder;

      let shouldStop = false;
      for (const evt of parsed.events) {
        if (events.length >= maxEvents) {
          shouldStop = true;
          break;
        }
        events.push(evt);
        if (evt.id !== null) {
          lastEventId = evt.id;
        }
        if (
          events.length >= maxEvents ||
          (options?.stopWhen && options.stopWhen(events))
        ) {
          shouldStop = true;
          break;
        }
      }

      if (!shouldStop) {
        lastEventId = parsed.lastEventId;
      }
      if (shouldStop) {
        controller.abort();
        break;
      }
    }
  } catch (err) {
    const isAbort =
      err instanceof Error &&
      (err.name === 'AbortError' || err.message.includes('aborted'));
    if (!isAbort) {
      throw err;
    }
  } finally {
    clearTimeout(timer);
  }

  return { status, contentType, events, lastEventId };
}
