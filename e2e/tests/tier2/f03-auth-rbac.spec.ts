import { expect, test } from '@playwright/test';
import { ApiClient, extractItems, pickString } from '../../helpers/api-client.ts';
import {
  createRoleSessions,
  getSeededCredentials,
  probeLoginRateLimit,
  registerTestUser,
} from '../../helpers/auth.ts';
import { loadEnvConfig } from '../../helpers/env.ts';
import { makeUniqueRunId } from '../../helpers/fixtures.ts';
import { assertCleanRender, attachPageGuards } from '../../helpers/ui-guard.ts';

const env = loadEnvConfig();

test.describe('F03: Auth, RBAC & OWASP Edge Cases (Tier 2)', () => {
  test('T2-F03-01 invalid login credentials return 401 and generic UI error', async ({
    page,
  }) => {
    const guards = attachPageGuards(page, {
      allowConsoleErrorPatterns: [/401/],
    });
    const creds = getSeededCredentials();

    await page.goto(`${env.baseUrl}/login`, { waitUntil: 'domcontentloaded' });
    await page
      .getByLabel(/username|email|identifier/i)
      .or(page.locator('input[name="email"], input[name="username"]'))
      .first()
      .fill(creds.ADMIN.email);
    await page
      .getByLabel(/password/i)
      .or(page.locator('input[type="password"]'))
      .first()
      .fill('WrongPassword!999');

    const loginPromise = page.waitForResponse(
      (r) =>
        r.url().includes('/api/v1/auth/login') &&
        r.request().method() === 'POST',
    );
    await page
      .getByRole('button', { name: /sign in|log in|login|submit/i })
      .first()
      .click();
    const res = await loginPromise;

    expect([401, 403]).toContain(res.status());
    await expect(page.locator('body')).toContainText(
      /invalid|incorrect|unauthorized|failed/i,
    );
    await assertCleanRender(page, guards, { allowMissingMain: true });
  });

  test('T2-F03-02 duplicate registration with existing username or email returns 409 or 400', async () => {
    const client = new ApiClient(env.apiUrl);
    const suffix = makeUniqueRunId('dupreg');
    const user = {
      username: `dup_${suffix}`,
      email: `dup_${suffix}@moneytrail.local`,
      password: 'ValidPassword@2026!',
    };

    const first = await registerTestUser(client, user);
    expect([200, 201]).toContain(first.status);

    const second = await registerTestUser(client, user);
    expect([400, 409]).toContain(second.status);
  });

  test('T2-F03-03 brute-force failed login burst triggers 429 rate limiting', async () => {
    const client = new ApiClient(env.apiUrl);
    const statuses = await probeLoginRateLimit(client, 30);
    expect(statuses).toContain(429);
  });

  test('T2-F03-04 cross-role RBAC denies Analyst and Investigator on privileged endpoints with 403', async () => {
    const sessions = await createRoleSessions(env);

    const analystCreateCase = await sessions.ANALYST.client.post(
      '/api/v1/cases',
      { title: 'Forbidden', description: 'Nope', priority: 'LOW' },
    );
    const analystImportCsv = await sessions.ANALYST.client.uploadCsv(
      '/api/v1/transactions/import-csv',
      'denied.csv',
      'senderAccount,receiverAccount,amount\nA,B,10\n',
    );
    const analystAudit = await sessions.ANALYST.client.get(
      '/api/v1/audit-logs',
    );
    const rulesRes = await sessions.ADMIN.client.get<unknown>(
      '/api/v1/detection/rules',
    );
    expect(rulesRes.status).toBe(200);
    const rules = extractItems(rulesRes.body);
    expect(rules.length).toBeGreaterThanOrEqual(1);
    const ruleId = pickString(rules[0] ?? {}, 'id', 'ruleId');
    expect(ruleId).toBeTruthy();

    const invTrain = await sessions.INVESTIGATOR.client.post(
      '/api/v1/detection/train',
      {},
    );
    const invRuleUpdate = await sessions.INVESTIGATOR.client.put(
      `/api/v1/detection/rules/${ruleId}`,
      { threshold: 1000 },
    );

    expect(analystCreateCase.status).toBe(403);
    expect(analystImportCsv.status).toBe(403);
    expect(analystAudit.status).toBe(403);
    expect(invTrain.status).toBe(403);
    expect(invRuleUpdate.status).toBe(403);
  });

  test('T2-F03-05 unauthenticated API access returns 401 and SQLi payload never exposes 500 stack traces', async () => {
    const unauth = new ApiClient(env.apiUrl);
    const txRes = await unauth.get('/api/v1/transactions');
    expect(txRes.status).toBe(401);

    const sqliLogin = await unauth.post('/api/v1/auth/login', {
      username: "' OR 1=1 --",
      email: "' OR 1=1 --",
      password: "' OR '1'='1",
    });
    expect(sqliLogin.status).toBeLessThan(500);
    expect([400, 401, 403, 429]).toContain(sqliLogin.status);
    expect(sqliLogin.rawText).not.toMatch(/SQLSyntaxError|PSQLException|stackTrace/i);
  });
});
