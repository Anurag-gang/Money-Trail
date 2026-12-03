import type { APIResponse, Page, Response } from '@playwright/test';
import {
  ApiClient,
  isRecord,
  pickString,
  type ApiResponse,
} from './api-client.ts';
import type { EnvConfig } from './env.ts';

export type UserRole = 'ADMIN' | 'INVESTIGATOR' | 'ANALYST';

export interface RoleCredentials {
  role: UserRole;
  displayRole: string;
  username: string;
  email: string;
  password: string;
}

export interface AuthSession {
  credentials: RoleCredentials;
  client: ApiClient;
  token: string | null;
  user: Record<string, unknown> | null;
}

export function getSeededCredentials(
  envOverrides?: Record<string, string | undefined>,
): Record<UserRole, RoleCredentials> {
  const source = envOverrides ?? process.env;
  return {
    ADMIN: {
      role: 'ADMIN',
      displayRole: 'Administrator',
      username: source['E2E_ADMIN_USERNAME'] ?? 'admin',
      email: source['E2E_ADMIN_EMAIL'] ?? 'admin@moneytrail.local',
      password: source['E2E_ADMIN_PASSWORD'] ?? 'Admin@MoneyTrail2026!',
    },
    INVESTIGATOR: {
      role: 'INVESTIGATOR',
      displayRole: 'Financial Investigator',
      username: source['E2E_INVESTIGATOR_USERNAME'] ?? 'investigator',
      email:
        source['E2E_INVESTIGATOR_EMAIL'] ?? 'investigator@moneytrail.local',
      password:
        source['E2E_INVESTIGATOR_PASSWORD'] ?? 'Investigator@MoneyTrail2026!',
    },
    ANALYST: {
      role: 'ANALYST',
      displayRole: 'Analyst',
      username: source['E2E_ANALYST_USERNAME'] ?? 'analyst',
      email: source['E2E_ANALYST_EMAIL'] ?? 'analyst@moneytrail.local',
      password: source['E2E_ANALYST_PASSWORD'] ?? 'Analyst@MoneyTrail2026!',
    },
  };
}

export function extractTokenFromLoginBody(body: unknown): string | null {
  if (!isRecord(body)) {
    return null;
  }
  const direct = pickString(
    body,
    'accessToken',
    'access_token',
    'token',
    'jwt',
  );
  if (direct) {
    return direct;
  }
  const nestedData = body['data'];
  if (isRecord(nestedData)) {
    return (
      pickString(nestedData, 'accessToken', 'access_token', 'token', 'jwt') ??
      null
    );
  }
  return null;
}

export async function registerTestUser(
  client: ApiClient,
  input: {
    username: string;
    email: string;
    password: string;
    fullName?: string;
  },
): Promise<ApiResponse<Record<string, unknown>>> {
  return client.post<Record<string, unknown>>('/api/v1/auth/register', {
    username: input.username,
    email: input.email,
    password: input.password,
    fullName: input.fullName ?? input.username,
  });
}

export async function loginViaApi(
  env: EnvConfig,
  credentials: RoleCredentials,
): Promise<{
  session: AuthSession;
  response: ApiResponse<Record<string, unknown>>;
}> {
  const client = new ApiClient(env.apiUrl);

  // Support backends accepting username or email in login identifier
  let response = await client.post<Record<string, unknown>>(
    '/api/v1/auth/login',
    {
      username: credentials.username,
      email: credentials.email,
      identifier: credentials.email,
      password: credentials.password,
    },
  );

  if (!response.ok && credentials.email !== credentials.username) {
    response = await client.post<Record<string, unknown>>(
      '/api/v1/auth/login',
      {
        username: credentials.email,
        password: credentials.password,
      },
    );
  }

  const token = extractTokenFromLoginBody(response.body);
  if (token) {
    client.setBearerToken(token);
  }

  let user: Record<string, unknown> | null = null;
  if (response.ok) {
    const meRes = await client.get<Record<string, unknown>>('/api/v1/auth/me');
    if (meRes.ok && isRecord(meRes.body)) {
      user = meRes.body;
    }
  }

  return {
    session: {
      credentials,
      client,
      token,
      user,
    },
    response,
  };
}

export async function createRoleSessions(
  env: EnvConfig,
): Promise<Record<UserRole, AuthSession>> {
  const creds = getSeededCredentials();
  const [admin, investigator, analyst] = await Promise.all([
    loginViaApi(env, creds.ADMIN),
    loginViaApi(env, creds.INVESTIGATOR),
    loginViaApi(env, creds.ANALYST),
  ]);

  if (!admin.response.ok) {
    throw new Error(
      `Admin login failed (${admin.response.status}): ${admin.response.rawText}`,
    );
  }
  if (!investigator.response.ok) {
    throw new Error(
      `Investigator login failed (${investigator.response.status}): ${investigator.response.rawText}`,
    );
  }
  if (!analyst.response.ok) {
    throw new Error(
      `Analyst login failed (${analyst.response.status}): ${analyst.response.rawText}`,
    );
  }

  return {
    ADMIN: admin.session,
    INVESTIGATOR: investigator.session,
    ANALYST: analyst.session,
  };
}

export async function probeLoginRateLimit(
  client: ApiClient,
  attempts = 30,
): Promise<number[]> {
  const statuses: number[] = [];
  for (let i = 0; i < attempts; i += 1) {
    const res = await client.post('/api/v1/auth/login', {
      username: `bruteforce_${i}@moneytrail.local`,
      email: `bruteforce_${i}@moneytrail.local`,
      password: 'WrongPassword123!',
    });
    statuses.push(res.status);
    if (res.status === 429) {
      break;
    }
  }
  return statuses;
}

export async function loginViaUi(
  page: Page,
  env: EnvConfig,
  credentials: RoleCredentials,
): Promise<void> {
  await page.goto(`${env.baseUrl}/login`, { waitUntil: 'domcontentloaded' });

  const identifierInput = page
    .getByLabel(/username|email|identifier/i)
    .or(page.locator('input[name="email"], input[name="username"]'))
    .first();
  const passwordInput = page
    .getByLabel(/password/i)
    .or(page.locator('input[type="password"]'))
    .first();
  const submitBtn = page
    .getByRole('button', { name: /sign in|log in|login|submit/i })
    .first();

  await identifierInput.fill(credentials.email);
  await passwordInput.fill(credentials.password);

  const loginResponsePromise = page.waitForResponse(
    (res) =>
      res.url().includes('/api/v1/auth/login') &&
      res.request().method() === 'POST',
  );
  await submitBtn.click();
  const loginRes = await loginResponsePromise;

  if (loginRes.status() === 401 && credentials.username !== credentials.email) {
    await identifierInput.fill(credentials.username);
    const retryPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/auth/login') &&
        res.request().method() === 'POST',
    );
    await submitBtn.click();
    await retryPromise;
  }

  await page.waitForURL((url) => !url.pathname.endsWith('/login'), {
    timeout: 20_000,
  });
}

export async function loginViaUiAndFetchMe(
  page: Page,
  env: EnvConfig,
  credentials: RoleCredentials,
): Promise<APIResponse> {
  let loginToken: string | null = null;
  const captureLoginToken = async (res: Response): Promise<void> => {
    if (
      res.url().includes('/api/v1/auth/login') &&
      res.request().method() === 'POST' &&
      res.ok()
    ) {
      try {
        loginToken = extractTokenFromLoginBody(await res.json());
      } catch {
        // ignore non-JSON login responses
      }
    }
  };

  page.on('response', captureLoginToken);
  await loginViaUi(page, env, credentials);
  page.off('response', captureLoginToken);

  if (!loginToken) {
    loginToken = await page.evaluate(() => {
      for (const store of [window.localStorage, window.sessionStorage]) {
        for (let i = 0; i < store.length; i += 1) {
          const key = store.key(i);
          if (!key) continue;
          const val = store.getItem(key)?.trim();
          if (
            val &&
            /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(val)
          ) {
            return val;
          }
        }
      }
      return null;
    });
  }

  if (loginToken) {
    return page.request.get(`${env.apiUrl}/api/v1/auth/me`, {
      headers: { Authorization: `Bearer ${loginToken}` },
    });
  }
  return page.request.get(`${env.apiUrl}/api/v1/auth/me`);
}
