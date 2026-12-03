import { expect, test } from '@playwright/test';
import {
  extractItems,
  isRecord,
  pickBoolean,
  pickNumber,
  pickString,
} from '../../helpers/api-client.ts';
import { getSeededCredentials, loginViaApi, loginViaUi } from '../../helpers/auth.ts';
import { loadEnvConfig } from '../../helpers/env.ts';
import { SYNTHETIC_SCENARIOS } from '../../helpers/fixtures.ts';
import {
  assertCleanRender,
  attachPageGuards,
  waitForApiAfter,
} from '../../helpers/ui-guard.ts';

const env = loadEnvConfig();

test.describe('F07: Deterministic Synthetic Generator (Tier 1)', () => {
  test('T1-F07-01 start simulation generates configurable synthetic transactions', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);

    const startRes = await session.client.post<Record<string, unknown>>(
      '/api/v1/simulations/start',
      {
        accountCount: 25,
        txCount: 100,
        suspiciousPct: 20,
        scenario: 'money_mule_network',
        seed: 42,
      },
    );
    expect([200, 201]).toContain(startRes.status);
    const simId = pickString(
      startRes.body,
      'simulationId',
      'simulation_id',
      'id',
    );
    expect(simId).toBeTruthy();

    await expect
      .poll(
        async () => {
          const statusRes = await session.client.get<Record<string, unknown>>(
            `/api/v1/simulations/${simId}`,
          );
          return pickString(statusRes.body, 'status') ?? '';
        },
        { timeout: 30_000 },
      )
      .toMatch(/COMPLETED|RUNNING|STOPPED/);
  });

  test('T1-F07-02 all 7 required synthetic scenarios are accepted', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);

    for (const scenario of SYNTHETIC_SCENARIOS) {
      const res = await session.client.post<Record<string, unknown>>(
        '/api/v1/simulations/start',
        {
          accountCount: 10,
          txCount: 10,
          suspiciousPct: scenario === 'normal' ? 0 : 30,
          scenario,
          seed: 7,
        },
      );
      expect(
        [200, 201],
        `Scenario ${scenario} failed with ${res.status}: ${res.rawText}`,
      ).toContain(res.status);
      const simId = pickString(res.body, 'simulationId', 'simulation_id', 'id');
      expect(simId).toBeTruthy();
    }
  });

  test('T1-F07-03 simulation lifecycle pause, resume, and stop transitions', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);

    const startRes = await session.client.post<Record<string, unknown>>(
      '/api/v1/simulations/start',
      {
        accountCount: 20,
        txCount: 500,
        speed: 10,
        suspiciousPct: 15,
        scenario: 'circular_network',
        seed: 101,
      },
    );
    expect([200, 201]).toContain(startRes.status);
    const simId = pickString(startRes.body, 'simulationId', 'simulation_id', 'id');
    expect(simId).toBeTruthy();

    const pauseRes = await session.client.post<Record<string, unknown>>(
      `/api/v1/simulations/${simId}/pause`,
      {},
    );
    expect([200, 202]).toContain(pauseRes.status);
    expect(pickString(pauseRes.body, 'status')).toMatch(/PAUSED/i);

    const resumeRes = await session.client.post<Record<string, unknown>>(
      `/api/v1/simulations/${simId}/resume`,
      {},
    );
    expect([200, 202]).toContain(resumeRes.status);
    expect(pickString(resumeRes.body, 'status')).toMatch(/RUNNING|COMPLETED/i);

    const stopRes = await session.client.post<Record<string, unknown>>(
      `/api/v1/simulations/${simId}/stop`,
      {},
    );
    expect([200, 202]).toContain(stopRes.status);
    expect(pickString(stopRes.body, 'status')).toMatch(/STOPPED|COMPLETED/i);
  });

  test('T1-F07-04 identical seed produces deterministic synthetic transaction properties', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);

    const runOne = await session.client.post<Record<string, unknown>>(
      '/api/v1/simulations/start',
      {
        accountCount: 10,
        txCount: 15,
        suspiciousPct: 20,
        scenario: 'structuring_like',
        seed: 12345,
      },
    );
    const runTwo = await session.client.post<Record<string, unknown>>(
      '/api/v1/simulations/start',
      {
        accountCount: 10,
        txCount: 15,
        suspiciousPct: 20,
        scenario: 'structuring_like',
        seed: 12345,
      },
    );
    expect([200, 201]).toContain(runOne.status);
    expect([200, 201]).toContain(runTwo.status);

    const simId1 = pickString(runOne.body, 'simulationId', 'simulation_id', 'id');
    const simId2 = pickString(runTwo.body, 'simulationId', 'simulation_id', 'id');

    const [txs1Res, txs2Res] = await Promise.all([
      session.client.get<unknown>('/api/v1/transactions', {
        query: { scenarioId: simId1, size: 50 },
      }),
      session.client.get<unknown>('/api/v1/transactions', {
        query: { scenarioId: simId2, size: 50 },
      }),
    ]);

    expect(txs1Res.status).toBe(200);
    expect(txs2Res.status).toBe(200);
    const amounts1 = extractItems(txs1Res.body)
      .map((item) => pickNumber(item, 'amount'))
      .sort((a, b) => (a ?? 0) - (b ?? 0));
    const amounts2 = extractItems(txs2Res.body)
      .map((item) => pickNumber(item, 'amount'))
      .sort((a, b) => (a ?? 0) - (b ?? 0));

    expect(amounts1.length).toBeGreaterThanOrEqual(1);
    expect(amounts1).toEqual(amounts2);
    const firstItem = extractItems(txs1Res.body)[0];
    expect(
      isRecord(firstItem) &&
        pickBoolean(firstItem, 'isSynthetic', 'is_synthetic') === true,
    ).toBe(true);
  });

  test('T1-F07-05 UI simulation controls clearly label generated feed as Synthetic', async ({
    page,
  }) => {
    const guards = attachPageGuards(page);
    const creds = getSeededCredentials();
    await loginViaUi(page, env, creds.INVESTIGATOR);
    await page.goto(`${env.baseUrl}/transactions`, { waitUntil: 'domcontentloaded' });
    await page.locator('main').waitFor({ state: 'visible' });

    const simTrigger = page
      .getByRole('button', { name: /start simulation|run simulation|simulate/i })
      .first();
    const { response } = await waitForApiAfter(
      page,
      '/api/v1/simulations',
      () => simTrigger.click(),
    );
    expect(response.status()).toBeLessThan(400);
    await expect(page.locator('body')).toContainText(/synthetic/i);
    await assertCleanRender(page, guards);
  });
});
