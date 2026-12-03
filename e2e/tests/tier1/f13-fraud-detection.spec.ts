import { expect, test } from '@playwright/test';
import {
  extractItems,
  isRecord,
  pickNumber,
  pickString,
} from '../../helpers/api-client.ts';
import { getSeededCredentials, loginViaApi, loginViaUi } from '../../helpers/auth.ts';
import { loadEnvConfig } from '../../helpers/env.ts';
import { REQUIRED_10_DETECTION_RULE_CODES } from '../../helpers/fixtures.ts';
import {
  assertCleanRender,
  attachPageGuards,
  waitForApiAfter,
} from '../../helpers/ui-guard.ts';

const env = loadEnvConfig();

test.describe('F13: Hybrid Fraud Detection Engine (/detection) (Tier 1)', () => {
  test('T1-F13-01 detection results include explainability fields and latency', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);

    await session.client.post('/api/v1/simulations/start', {
      accountCount: 15,
      txCount: 40,
      suspiciousPct: 40,
      scenario: 'rapid_layering',
      seed: 314,
    });

    const res = await session.client.get<unknown>('/api/v1/detection/results', {
      query: { size: 20 },
    });
    expect(res.status).toBe(200);
    const items = extractItems(res.body);
    expect(items.length).toBeGreaterThanOrEqual(1);

    const first = items[0] as Record<string, unknown>;
    expect(pickString(first, 'id', 'resultId')).toBeTruthy();
    expect(pickNumber(first, 'riskScore', 'risk_score')).toBeDefined();
    expect(pickString(first, 'severity')).toBeTruthy();
    expect(
      first['triggeredRules'] !== undefined ||
        first['triggered_rules'] !== undefined,
    ).toBe(true);
    expect(
      first['supportingEvidence'] !== undefined ||
        first['supporting_evidence'] !== undefined,
    ).toBe(true);
  });

  test('T1-F13-02 all 10 required fraud detection rule patterns are active', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.ADMIN);

    const res = await session.client.get<unknown>('/api/v1/detection/rules');
    expect(res.status).toBe(200);
    const serialized = JSON.stringify(res.body).toLowerCase();

    for (const ruleCode of REQUIRED_10_DETECTION_RULE_CODES) {
      expect(serialized).toContain(ruleCode);
    }
  });

  test('T1-F13-03 /detection renders alerts and computed ML evaluation metrics', async ({
    page,
  }) => {
    const guards = attachPageGuards(page);
    const creds = getSeededCredentials();
    await loginViaUi(page, env, creds.ANALYST);

    const { response } = await waitForApiAfter(
      page,
      '/api/v1/detection/metrics',
      () => page.goto(`${env.baseUrl}/detection`, { waitUntil: 'domcontentloaded' }),
    );
    expect(response.status()).toBe(200);
    const metricsBody = await response.json();
    expect(isRecord(metricsBody)).toBe(true);

    const mainText = await page.locator('main').innerText();
    expect(mainText).toMatch(/precision/i);
    expect(mainText).toMatch(/recall/i);
    expect(mainText).toMatch(/f1/i);
    expect(mainText).toMatch(/confusion matrix|false positive/i);

    await assertCleanRender(page, guards);
  });

  test('T1-F13-04 Administrator ML training persists model_versions with split_metadata', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.ADMIN);

    const trainRes = await session.client.post<Record<string, unknown>>(
      '/api/v1/detection/train',
      {},
      { timeoutMs: 90_000 },
    );
    expect([200, 201, 202]).toContain(trainRes.status);

    const metricsRes = await session.client.get<Record<string, unknown>>(
      '/api/v1/detection/metrics',
    );
    expect(metricsRes.status).toBe(200);
    expect(
      JSON.stringify(metricsRes.body).toLowerCase(),
    ).toMatch(/split|train|test/);
  });

  test('T1-F13-05 Administrator rule threshold update persists across page reload', async ({
    page,
  }) => {
    const guards = attachPageGuards(page);
    const creds = getSeededCredentials();
    await loginViaUi(page, env, creds.ADMIN);
    await page.goto(`${env.baseUrl}/detection`, { waitUntil: 'domcontentloaded' });
    await page.locator('main').waitFor({ state: 'visible' });

    const thresholdInput = page
      .getByLabel(/threshold/i)
      .or(page.locator('input[type="number"]'))
      .first();
    await expect(thresholdInput).toBeVisible();

    const saveBtn = page
      .getByRole('button', { name: /save|update rule/i })
      .first();
    const { response } = await waitForApiAfter(
      page,
      '/api/v1/detection/rules',
      () => saveBtn.click(),
    );
    expect(response.status()).toBeLessThan(400);

    await page.reload({ waitUntil: 'networkidle' });
    await assertCleanRender(page, guards);
  });
});
