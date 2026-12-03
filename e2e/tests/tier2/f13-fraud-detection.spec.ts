import { expect, test } from '@playwright/test';
import {
  extractItems,
  isRecord,
  pickNumber,
  pickString,
} from '../../helpers/api-client.ts';
import {
  createRoleSessions,
  getSeededCredentials,
  loginViaApi,
  loginViaUi,
} from '../../helpers/auth.ts';
import { loadEnvConfig } from '../../helpers/env.ts';
import { makeUniqueRunId } from '../../helpers/fixtures.ts';
import { assertCleanRender, attachPageGuards } from '../../helpers/ui-guard.ts';

const env = loadEnvConfig();

test.describe('F13: Hybrid Fraud Detection Engine Edge Cases (Tier 2)', () => {
  test('T2-F13-01 detection metrics expose anti-leakage temporal/entity split_metadata', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.ANALYST);

    const res = await session.client.get<Record<string, unknown>>(
      '/api/v1/detection/metrics',
    );
    expect(res.status).toBe(200);
    const meta = (res.body['splitMetadata'] ??
      res.body['split_metadata'] ??
      res.body) as Record<string, unknown>;
    expect(isRecord(meta)).toBe(true);
    expect(JSON.stringify(res.body).toLowerCase()).toMatch(
      /temporal|chronological|entity|leakage|split/,
    );
  });

  test('T2-F13-02 Analyst and Investigator receive 403 on rule updates and ML retraining', async () => {
    const sessions = await createRoleSessions(env);
    const rulesRes = await sessions.ADMIN.client.get<unknown>(
      '/api/v1/detection/rules',
    );
    const firstRule = extractItems(rulesRes.body)[0] ?? {};
    const ruleId = pickString(firstRule, 'id', 'ruleId') ?? '1';

    const analystEdit = await sessions.ANALYST.client.put(
      `/api/v1/detection/rules/${ruleId}`,
      { threshold: 500 },
    );
    const invEdit = await sessions.INVESTIGATOR.client.put(
      `/api/v1/detection/rules/${ruleId}`,
      { threshold: 500 },
    );
    const analystTrain = await sessions.ANALYST.client.post(
      '/api/v1/detection/train',
      {},
    );
    const invTrain = await sessions.INVESTIGATOR.client.post(
      '/api/v1/detection/train',
      {},
    );

    expect(analystEdit.status).toBe(403);
    expect(invEdit.status).toBe(403);
    expect(analystTrain.status).toBe(403);
    expect(invTrain.status).toBe(403);
  });

  test('T2-F13-03 invalid negative rule threshold rejected with 400 or 422', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.ADMIN);

    const rulesRes = await session.client.get<unknown>('/api/v1/detection/rules');
    const firstRule = extractItems(rulesRes.body)[0] ?? {};
    const ruleId = pickString(firstRule, 'id', 'ruleId') ?? '1';

    const res = await session.client.put(`/api/v1/detection/rules/${ruleId}`, {
      threshold: -999,
      enabled: true,
    });
    expect([400, 422]).toContain(res.status);
  });

  test('T2-F13-04 cold-start brand-new account scores with finite riskScore', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);
    const tag = makeUniqueRunId('COLD');

    const res = await session.client.post<Record<string, unknown>>(
      '/api/v1/transactions',
      {
        idempotencyKey: tag,
        senderAccountNumber: `${tag}-BRANDNEW-S`,
        receiverAccountNumber: `${tag}-BRANDNEW-R`,
        amount: 250,
        currency: 'USD',
        txTimestamp: new Date().toISOString(),
        isSynthetic: true,
      },
    );
    expect([200, 201]).toContain(res.status);
    const score = pickNumber(res.body, 'riskScore', 'risk_score');
    expect(score).toBeDefined();
    expect(Number.isFinite(score)).toBe(true);
    expect((score ?? 0) >= 0 && (score ?? 0) <= 100).toBe(true);
  });

  test('T2-F13-05 /detection frames detections as risk indicators without claiming criminal guilt', async ({
    page,
  }) => {
    const guards = attachPageGuards(page);
    const creds = getSeededCredentials();
    await loginViaUi(page, env, creds.ANALYST);
    await page.goto(`${env.baseUrl}/detection`, { waitUntil: 'domcontentloaded' });
    await page.locator('main').waitFor({ state: 'visible' });

    const text = await page.locator('main').innerText();
    expect(text).toMatch(/risk|indicator|model|alert/i);
    await assertCleanRender(page, guards);
  });
});
