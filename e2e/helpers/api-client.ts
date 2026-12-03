export interface ProblemDetail {
  type?: string;
  title?: string;
  status?: number;
  detail?: string;
  instance?: string;
  message?: string;
  error?: string;
  [key: string]: unknown;
}

export interface ApiResponse<T = unknown> {
  status: number;
  ok: boolean;
  headers: Headers;
  body: T;
  rawText: string;
  bytes: Uint8Array;
  problem: ProblemDetail | null;
  durationMs: number;
}

export interface ApiRequestOptions {
  headers?: Record<string, string>;
  query?: Record<string, string | number | boolean | undefined>;
  timeoutMs?: number;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function pickField<T = unknown>(
  obj: Record<string, unknown>,
  ...keys: string[]
): T | undefined {
  for (const key of keys) {
    if (key in obj && obj[key] !== undefined && obj[key] !== null) {
      return obj[key] as T;
    }
  }
  return undefined;
}

export function pickString(
  obj: Record<string, unknown>,
  ...keys: string[]
): string | undefined {
  const val = pickField(obj, ...keys);
  if (typeof val === 'string') {
    return val;
  }
  if (typeof val === 'number' || typeof val === 'boolean') {
    return String(val);
  }
  return undefined;
}

export function pickNumber(
  obj: Record<string, unknown>,
  ...keys: string[]
): number | undefined {
  const val = pickField(obj, ...keys);
  if (typeof val === 'number' && Number.isFinite(val)) {
    return val;
  }
  if (typeof val === 'string' && val.trim() !== '') {
    const parsed = Number(val);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return undefined;
}

export function pickBoolean(
  obj: Record<string, unknown>,
  ...keys: string[]
): boolean | undefined {
  const val = pickField(obj, ...keys);
  if (typeof val === 'boolean') {
    return val;
  }
  if (val === 'true') {
    return true;
  }
  if (val === 'false') {
    return false;
  }
  return undefined;
}

export function pickArray<T = unknown>(
  obj: Record<string, unknown>,
  ...keys: string[]
): T[] {
  const val = pickField(obj, ...keys);
  return Array.isArray(val) ? (val as T[]) : [];
}

export function extractItems(body: unknown): Record<string, unknown>[] {
  if (Array.isArray(body)) {
    return body.filter(isRecord);
  }
  if (!isRecord(body)) {
    return [];
  }
  const nested = pickField(
    body,
    'items',
    'content',
    'data',
    'results',
    'records',
    'rows',
    'transactions',
    'alerts',
    'cases',
    'investigations',
    'rules',
    'logs',
    'auditLogs',
    'audit_logs',
  );
  if (Array.isArray(nested)) {
    return nested.filter(isRecord);
  }
  return [];
}

export function parseProblemDetail(
  status: number,
  headers: Headers,
  parsedBody: unknown,
): ProblemDetail | null {
  const contentType = headers.get('content-type') ?? '';
  if (status < 400 && !contentType.includes('problem+json')) {
    return null;
  }
  if (!isRecord(parsedBody)) {
    return null;
  }
  return parsedBody as ProblemDetail;
}

export class ApiClient {
  private baseUrl: string;
  private bearerToken: string | null = null;
  private cookieStore: Map<string, string> = new Map();
  private defaultHeaders: Record<string, string> = {};

  constructor(baseUrl: string, defaultHeaders?: Record<string, string>) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    if (defaultHeaders) {
      this.defaultHeaders = { ...defaultHeaders };
    }
  }

  getBaseUrl(): string {
    return this.baseUrl;
  }

  setBearerToken(token: string | null): void {
    this.bearerToken = token;
  }

  getBearerToken(): string | null {
    return this.bearerToken;
  }

  setCookies(cookieHeader: string | null): void {
    this.cookieStore.clear();
    if (!cookieHeader) {
      return;
    }
    for (const part of cookieHeader.split(';')) {
      const eqIdx = part.indexOf('=');
      if (eqIdx > 0) {
        const k = part.slice(0, eqIdx).trim();
        const v = part.slice(eqIdx + 1).trim();
        if (k) {
          this.cookieStore.set(k, v);
        }
      }
    }
  }

  getCookieHeader(): string | null {
    if (this.cookieStore.size === 0) {
      return null;
    }
    return Array.from(this.cookieStore.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }

  setDefaultHeader(key: string, value: string): void {
    this.defaultHeaders[key] = value;
  }

  clearAuth(): void {
    this.bearerToken = null;
    this.cookieStore.clear();
  }

  private buildUrl(
    path: string,
    query?: Record<string, string | number | boolean | undefined>,
  ): string {
    const normalizedPath = path.startsWith('/') ? path : `/${path}`;
    const url = new URL(`${this.baseUrl}${normalizedPath}`);
    if (query) {
      for (const [k, v] of Object.entries(query)) {
        if (v !== undefined) {
          url.searchParams.set(k, String(v));
        }
      }
    }
    return url.toString();
  }

  private mergeAuthHeaders(extra?: Record<string, string>): Record<string, string> {
    const headers: Record<string, string> = {
      ...this.defaultHeaders,
      ...extra,
    };
    if (this.bearerToken && !headers['Authorization'] && !headers['authorization']) {
      headers['Authorization'] = `Bearer ${this.bearerToken}`;
    }
    const cookieHeader = this.getCookieHeader();
    if (cookieHeader && !headers['Cookie'] && !headers['cookie']) {
      headers['Cookie'] = cookieHeader;
    }
    return headers;
  }

  private captureSetCookies(headers: Headers): void {
    const anyHeaders = headers as Headers & { getSetCookie?: () => string[] };
    const setCookies =
      typeof anyHeaders.getSetCookie === 'function'
        ? anyHeaders.getSetCookie()
        : headers.get('set-cookie')
          ? [headers.get('set-cookie') as string]
          : [];

    for (const raw of setCookies) {
      const firstSegment = raw.split(';')[0] ?? '';
      const eqIdx = firstSegment.indexOf('=');
      if (eqIdx > 0) {
        const name = firstSegment.slice(0, eqIdx).trim();
        const value = firstSegment.slice(eqIdx + 1).trim();
        if (value === '' || raw.toLowerCase().includes('max-age=0')) {
          this.cookieStore.delete(name);
        } else {
          this.cookieStore.set(name, value);
        }
      }
    }
  }

  async request<T = unknown>(
    method: string,
    path: string,
    body?: unknown,
    options?: ApiRequestOptions,
  ): Promise<ApiResponse<T>> {
    const url = this.buildUrl(path, options?.query);
    const headers = this.mergeAuthHeaders(options?.headers);

    let fetchBody: BodyInit | undefined;
    if (body !== undefined) {
      if (
        typeof body === 'string' ||
        body instanceof FormData ||
        body instanceof Uint8Array
      ) {
        fetchBody = body as BodyInit;
      } else {
        if (!headers['Content-Type'] && !headers['content-type']) {
          headers['Content-Type'] = 'application/json';
        }
        fetchBody = JSON.stringify(body);
      }
    }

    const controller = new AbortController();
    const timeoutMs = options?.timeoutMs ?? 30_000;
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const start = Date.now();

    try {
      const init: RequestInit = {
        method,
        headers,
        signal: controller.signal,
      };
      if (fetchBody !== undefined) {
        init.body = fetchBody;
      }

      const res = await fetch(url, init);
      const durationMs = Date.now() - start;
      this.captureSetCookies(res.headers);

      const arrayBuffer = await res.arrayBuffer();
      const bytes = new Uint8Array(arrayBuffer);
      const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
      const isBinary =
        contentType.includes('application/pdf') ||
        contentType.includes('application/octet-stream');

      const rawText = isBinary ? '' : new TextDecoder('utf-8').decode(bytes);
      let parsedBody: unknown = rawText;

      if (!isBinary && rawText.trim().length > 0) {
        if (
          contentType.includes('json') ||
          rawText.trim().startsWith('{') ||
          rawText.trim().startsWith('[')
        ) {
          try {
            parsedBody = JSON.parse(rawText);
          } catch {
            parsedBody = rawText;
          }
        }
      }

      const problem = parseProblemDetail(res.status, res.headers, parsedBody);

      return {
        status: res.status,
        ok: res.ok,
        headers: res.headers,
        body: parsedBody as T,
        rawText,
        bytes,
        problem,
        durationMs,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  get<T = unknown>(
    path: string,
    options?: ApiRequestOptions,
  ): Promise<ApiResponse<T>> {
    return this.request<T>('GET', path, undefined, options);
  }

  post<T = unknown>(
    path: string,
    body?: unknown,
    options?: ApiRequestOptions,
  ): Promise<ApiResponse<T>> {
    return this.request<T>('POST', path, body, options);
  }

  put<T = unknown>(
    path: string,
    body?: unknown,
    options?: ApiRequestOptions,
  ): Promise<ApiResponse<T>> {
    return this.request<T>('PUT', path, body, options);
  }

  patch<T = unknown>(
    path: string,
    body?: unknown,
    options?: ApiRequestOptions,
  ): Promise<ApiResponse<T>> {
    return this.request<T>('PATCH', path, body, options);
  }

  delete<T = unknown>(
    path: string,
    options?: ApiRequestOptions,
  ): Promise<ApiResponse<T>> {
    return this.request<T>('DELETE', path, undefined, options);
  }

  uploadCsv<T = unknown>(
    path: string,
    filename: string,
    csvContent: string,
    extraFields?: Record<string, string>,
    options?: ApiRequestOptions,
  ): Promise<ApiResponse<T>> {
    const form = new FormData();
    const blob = new Blob([csvContent], { type: 'text/csv' });
    form.append('file', blob, filename);
    if (extraFields) {
      for (const [k, v] of Object.entries(extraFields)) {
        form.append(k, v);
      }
    }
    return this.request<T>('POST', path, form, options);
  }

  uploadBinary<T = unknown>(
    path: string,
    filename: string,
    bytes: Uint8Array,
    contentType: string,
    options?: ApiRequestOptions,
  ): Promise<ApiResponse<T>> {
    const form = new FormData();
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy.buffer], { type: contentType });
    form.append('file', blob, filename);
    return this.request<T>('POST', path, form, options);
  }
}
