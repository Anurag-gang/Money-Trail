import assert from 'node:assert/strict';
import http from 'node:http';
import { describe, it } from 'node:test';
import { ApiClient } from '../../helpers/api-client.ts';
import {
  collectSseEvents,
  parseSseChunk,
  SseDeduplicator,
} from '../../helpers/sse.ts';

describe('sse helper', () => {
  it('parses chunked SSE frames, comments, and Last-Event-ID cleanly', () => {
    const chunk1 = [
      ': heartbeat',
      '',
      'id: evt-1',
      'event: transaction.ingested',
      'data: {"eventId":"uuid-1","amount":500}',
      '',
      'id: evt-2',
      'data: {"eventId":"uuid-2",',
    ].join('\n');

    const res1 = parseSseChunk(chunk1);
    assert.equal(res1.events.length, 1);
    assert.equal(res1.events[0]?.id, 'evt-1');
    assert.equal(res1.events[0]?.event, 'transaction.ingested');
    assert.equal(res1.lastEventId, 'evt-1');

    const chunk2 = '"amount":900}\n\n';
    const res2 = parseSseChunk(chunk2, res1.remainder, res1.lastEventId);
    assert.equal(res2.events.length, 1);
    assert.equal(res2.events[0]?.id, 'evt-2');
    assert.deepEqual(res2.events[0]?.parsedData, {
      eventId: 'uuid-2',
      amount: 900,
    });
    assert.equal(res2.lastEventId, 'evt-2');
  });

  it('deduplicates repeated eventIds and enforces bounded LRU capacity', () => {
    const dedup = new SseDeduplicator(2);
    const e1 = {
      id: '1',
      event: 'alert',
      data: '{"eventId":"e1"}',
      parsedData: { eventId: 'e1' },
      retry: null,
    };
    const e1Dup = {
      id: '1',
      event: 'alert',
      data: '{"eventId":"e1"}',
      parsedData: { eventId: 'e1' },
      retry: null,
    };
    const e2 = {
      id: '2',
      event: 'alert',
      data: '{"eventId":"e2"}',
      parsedData: { eventId: 'e2' },
      retry: null,
    };
    const e3 = {
      id: '3',
      event: 'alert',
      data: '{"eventId":"e3"}',
      parsedData: { eventId: 'e3' },
      retry: null,
    };

    assert.equal(dedup.accept(e1), true);
    assert.equal(dedup.accept(e1Dup), false);
    assert.equal(dedup.accept(e2), true);
    assert.equal(dedup.size(), 2);
    assert.equal(dedup.accept(e3), true);
    assert.equal(dedup.size(), 2);
    assert.equal(dedup.getLastEventId(), '3');
  });

  it('updates lastEventId without emitting an event for data-less id-only frames', () => {
    const res = parseSseChunk('id: 11\n\n');
    assert.equal(res.lastEventId, '11');
    assert.equal(res.events.length, 0);
  });

  it('enforces maxEvents strictly even when multiple SSE events arrive in one chunk', async () => {
    const server = http.createServer((_req, res) => {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      });
      res.write(
        'id: 1\ndata: {"eventId":"e1"}\n\nid: 2\ndata: {"eventId":"e2"}\n\n',
      );
      res.end();
    });

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });

    try {
      const address = server.address();
      if (!address || typeof address === 'string') {
        throw new Error('Unexpected server address');
      }
      const client = new ApiClient(`http://127.0.0.1:${address.port}`);
      const collected = await collectSseEvents(client, {
        path: '/api/v1/stream/events',
        maxEvents: 1,
        timeoutMs: 3000,
      });

      assert.equal(collected.status, 200);
      assert.equal(collected.events.length, 1);
      assert.equal(collected.events[0]?.id, '1');
      assert.equal(collected.lastEventId, '1');
    } finally {
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    }
  });
});
