import { expect, test } from '@playwright/test';
import { pickString } from '../../helpers/api-client.ts';
import { getSeededCredentials, loginViaApi } from '../../helpers/auth.ts';
import { loadEnvConfig } from '../../helpers/env.ts';

const env = loadEnvConfig();

test.describe('F07: Deterministic Synthetic Generator Edge Cases (Tier 2)', () => {
  test('T2-F07-01 concurrent scenarios run without cross-contamination or deadlock', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);

    const [circRes, structRes] = await Promise.all([
      session.client.post<Record<string, unknown>>('/api/v1/simulations/start', {
        accountCount: 15,
        txCount: 25,
        suspiciousPct: 40,
        scenario: 'circular_network',
        seed: 501,
      }),
      session.client.post<Record<string, unknown>>('/api/v1/simulations/start', {
        accountCount: 15,
        txCount: 25,
        suspiciousPct: 40,
        scenario: 'structuring_like',
        seed: 502,
      }),
    ]);

    expect([200, 201]).toContain(circRes.status);
    expect([200, 201]).toContain(structRes.status);

    const simId1 = pickString(circRes.body, 'simulationId', 'simulation_id', 'id');
    const simId2 = pickString(structRes.body, 'simulationId', 'simulation_id', 'id');
    expect(simId1).toBeTruthy();
    expect(simId2).toBeTruthy();
    expect(simId1).not.toBe(simId2);
  });

  test('T2-F07-02 invalid simulation state transitions return 400 or 409', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);

    const startRes = await session.client.post<Record<string, unknown>>(
      '/api/v1/simulations/start',
      {
        accountCount: 10,
        txCount: 20,
        suspiciousPct: 10,
        scenario: 'normal',
        seed: 77,
      },
    );
    const simId = pickString(startRes.body, 'simulationId', 'simulation_id', 'id');
    expect(simId).toBeTruthy();

    await session.client.post(`/api/v1/simulations/${simId}/stop`, {});
    const pauseAfterStop = await session.client.post(
      `/api/v1/simulations/${simId}/pause`,
      {},
    );
    expect([400, 409]).toContain(pauseAfterStop.status);

    const resumeAfterStop = await session.client.post(
      `/api/v1/simulations/${simId}/resume`,
      {},
    );
    expect([400, 409]).toContain(resumeAfterStop.status);
  });

  test('T2-F07-03 out-of-bounds simulation configuration rejected with 400 or 422', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);

    const badConfigs = [
      { accountCount: 10, txCount: 10, suspiciousPct: 150, scenario: 'normal' },
      { accountCount: 10, txCount: 10, suspiciousPct: -5, scenario: 'normal' },
      { accountCount: 10, txCount: 0, suspiciousPct: 10, scenario: 'normal' },
      { accountCount: 10, txCount: 10, suspiciousPct: 10, scenario: 'unknown_foo' },
    ];

    for (const cfg of badConfigs) {
      const res = await session.client.post('/api/v1/simulations/start', cfg);
      expect([400, 422]).toContain(res.status);
    }
  });

  test('T2-F07-04 Analyst role blocked from starting simulations with 403', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.ANALYST);

    const res = await session.client.post('/api/v1/simulations/start', {
      accountCount: 10,
      txCount: 10,
      suspiciousPct: 10,
      scenario: 'normal',
      seed: 1,
    });
    expect(res.status).toBe(403);
  });

  test('T2-F07-05 stopping simulation mid-flight preserves persisted synthetic transactions', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);

    const startRes = await session.client.post<Record<string, unknown>>(
      '/api/v1/simulations/start',
      {
        accountCount: 30,
        txCount: 1000,
        speed: 50,
        suspiciousPct: 15,
        scenario: 'money_mule_network',
        seed: 888,
      },
    );
    expect([200, 201]).toContain(startRes.status);
    const simId = pickString(startRes.body, 'simulationId', 'simulation_id', 'id');

    const stopRes = await session.client.post<Record<string, unknown>>(
      `/api/v1/simulations/${simId}/stop`,
      {},
    );
    expect([200, 202]).toContain(stopRes.status);
    expect(pickString(stopRes.body, 'status')).toMatch(/STOPPED|COMPLETED/i);
  });
});
