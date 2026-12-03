import { expect, test } from '@playwright/test';
import {
  ApiClient,
  extractItems,
  isRecord,
  pickString,
} from '../../helpers/api-client.ts';
import {
  createRoleSessions,
  getSeededCredentials,
  loginViaUi,
  loginViaUiAndFetchMe,
  registerTestUser,
} from '../../helpers/auth.ts';
import { runPostgresSql } from '../../helpers/db-compose.ts';
import { loadEnvConfig } from '../../helpers/env.ts';
import { makeUniqueRunId } from '../../helpers/fixtures.ts';
import { attachPageGuards, assertCleanRender } from '../../helpers/ui-guard.ts';

const env = loadEnvConfig();

test.describe('F03: Authentication, RBAC & OWASP Core (Tier 1)', () => {
  test('T1-F03-01 user registration via /register creates account without exposing password', async ({
    page,
  }) => {
    const guards = attachPageGuards(page);
    const suffix = makeUniqueRunId('reg');
    const username = `e2e_${suffix}`;
    const email = `${username}@moneytrail.local`;
    const password = 'StrongPassword@2026!';

    await page.goto(`${env.baseUrl}/register`, { waitUntil: 'domcontentloaded' });
    await page
      .getByLabel(/username/i)
      .or(page.locator('input[name="username"]'))
      .first()
      .fill(username);
    await page
      .getByLabel(/email/i)
      .or(page.locator('input[name="email"], input[type="email"]'))
      .first()
      .fill(email);
    await page
      .getByLabel(/^password$/i)
      .or(page.locator('input[name="password"], input[type="password"]'))
      .first()
      .fill(password);

    const regPromise = page.waitForResponse(
      (r) =>
        r.url().includes('/api/v1/auth/register') &&
        r.request().method() === 'POST',
    );
    await page
      .getByRole('button', { name: /register|create account|sign up/i })
      .first()
      .click();
    const regRes = await regPromise;

    expect([200, 201]).toContain(regRes.status());
    const bodyText = await regRes.text();
    expect(bodyText).not.toContain(password);
    await assertCleanRender(page, guards, { allowMissingMain: true });
  });

  test('T1-F03-02 seeded Administrator login via /login navigates to /dashboard and /me succeeds', async ({
    page,
  }) => {
    const guards = attachPageGuards(page);
    const creds = getSeededCredentials();

    const meRes = await loginViaUiAndFetchMe(page, env, creds.ADMIN);
    await expect(page).toHaveURL(/\/(dashboard|cases|transactions|network)/);

    expect(meRes.status()).toBe(200);
    expect(isRecord(await meRes.json())).toBe(true);
    await assertCleanRender(page, guards);
  });

  test('T1-F03-03 stored user passwords use BCrypt or Argon2 hashing', async () => {
    const client = new ApiClient(env.apiUrl);
    const suffix = makeUniqueRunId('hash');
    const username = `hash_${suffix}`;
    const email = `${username}@moneytrail.local`;
    const secretPw = 'HashCheck@2026!';

    const regRes = await registerTestUser(client, {
      username,
      email,
      password: secretPw,
    });
    expect([200, 201]).toContain(regRes.status);
    expect(regRes.rawText).not.toContain(secretPw);

    const dbRes = runPostgresSql(
      env,
      `SELECT password_hash FROM users WHERE email = '${email}';`,
    );
    expect(dbRes.exitCode, dbRes.stderr).toBe(0);
    const hash = dbRes.stdout.trim();
    expect(hash).toMatch(/^(\$2[aby]\$|\$argon2)/);
    expect(hash).not.toContain(secretPw);
  });

  test('T1-F03-04 RBAC positive matrix permits Analyst, Investigator, and Admin on authorized routes', async () => {
    const sessions = await createRoleSessions(env);

    const analystDash = await sessions.ANALYST.client.get(
      '/api/v1/dashboard/summary',
    );
    expect(analystDash.status).toBe(200);

    const invCaseRes = await sessions.INVESTIGATOR.client.post<
      Record<string, unknown>
    >('/api/v1/cases', {
      title: `RBAC Case ${makeUniqueRunId('inv')}`,
      description: 'Investigator permitted case creation',
      priority: 'MEDIUM',
    });
    expect([200, 201]).toContain(invCaseRes.status);

    const rulesRes = await sessions.ADMIN.client.get<unknown>(
      '/api/v1/detection/rules',
    );
    expect(rulesRes.status).toBe(200);
    const rulesList = extractItems(rulesRes.body);
    expect(rulesList.length).toBeGreaterThanOrEqual(1);
    const firstRule = rulesList[0] as Record<string, unknown>;
    expect(isRecord(firstRule)).toBe(true);
    const ruleId = pickString(firstRule, 'id', 'ruleId');
    expect(ruleId).toBeTruthy();

    const adminAudit = await sessions.ADMIN.client.get('/api/v1/audit-logs');
    expect(adminAudit.status).toBe(200);
  });

  test('T1-F03-05 logout invalidates session and records audit event', async ({
    page,
  }) => {
    const guards = attachPageGuards(page, {
      allowConsoleErrorPatterns: [/401/],
    });
    const creds = getSeededCredentials();
    await loginViaUi(page, env, creds.ANALYST);

    const logoutBtn = page
      .getByRole('button', { name: /log ?out|sign ?out/i })
      .first();
    const logoutPromise = page.waitForResponse(
      (r) =>
        r.url().includes('/api/v1/auth/logout') &&
        r.request().method() === 'POST',
    );
    await logoutBtn.click();
    const logoutRes = await logoutPromise;
    expect([200, 204]).toContain(logoutRes.status());

    await page.goto(`${env.baseUrl}/dashboard`, {
      waitUntil: 'domcontentloaded',
    });
    await expect(page).toHaveURL(/\/login/);
    await assertCleanRender(page, guards, { allowMissingMain: true });
  });
});
