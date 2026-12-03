import { expect, test } from '@playwright/test';
import { pickArray, pickNumber } from '../../helpers/api-client.ts';
import { getSeededCredentials, loginViaApi } from '../../helpers/auth.ts';
import { loadEnvConfig } from '../../helpers/env.ts';
import { makeUniqueRunId } from '../../helpers/fixtures.ts';

const env = loadEnvConfig();

test.describe('F12: Follow the Money Engine Edge Cases (Tier 2)', () => {
  test('T2-F12-01 cycle traversal terminates cleanly without double-counting uniqueSum', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);
    const tag = makeUniqueRunId('CYCDUP');

    await session.client.post('/api/v1/transactions/batch', {
      transactions: [
        {
          idempotencyKey: `${tag}-1`,
          senderAccountNumber: `${tag}-A`,
          receiverAccountNumber: `${tag}-B`,
          amount: 1000,
          currency: 'USD',
          txTimestamp: new Date(Date.now() - 90_000).toISOString(),
          isSynthetic: true,
        },
        {
          idempotencyKey: `${tag}-2`,
          senderAccountNumber: `${tag}-B`,
          receiverAccountNumber: `${tag}-C`,
          amount: 1000,
          currency: 'USD',
          txTimestamp: new Date(Date.now() - 60_000).toISOString(),
          isSynthetic: true,
        },
        {
          idempotencyKey: `${tag}-3`,
          senderAccountNumber: `${tag}-C`,
          receiverAccountNumber: `${tag}-A`,
          amount: 1000,
          currency: 'USD',
          txTimestamp: new Date(Date.now() - 30_000).toISOString(),
          isSynthetic: true,
        },
      ],
    });

    const res = await session.client.post<Record<string, unknown>>(
      '/api/v1/investigations/trace',
      { sourceAccount: `${tag}-A`, maxDepth: 5, minAmount: 100 },
    );
    expect(res.status).toBe(200);
    const uniqueSum = pickNumber(
      res.body,
      'uniqueTransactionSum',
      'unique_transaction_sum',
      'uniqueSum',
    );
    expect(uniqueSum).toBe(3000);
  });

  test('T2-F12-02 invalid hop depth 0, -1, and 99 rejected with 400 or 422', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.ANALYST);

    for (const badDepth of [0, -1, 99]) {
      const res = await session.client.post('/api/v1/investigations/trace', {
        sourceAccount: 'ANY-ACCT',
        maxDepth: badDepth,
        minAmount: 10,
      });
      expect([400, 422]).toContain(res.status);
    }
  });

  test('T2-F12-03 negative minAmount and inverted time window rejected with 400 or 422', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.ANALYST);

    const negAmountRes = await session.client.post(
      '/api/v1/investigations/trace',
      { sourceAccount: 'ANY-ACCT', maxDepth: 3, minAmount: -10 },
    );
    expect([400, 422]).toContain(negAmountRes.status);

    const invertedWindowRes = await session.client.post(
      '/api/v1/investigations/trace',
      {
        sourceAccount: 'ANY-ACCT',
        maxDepth: 3,
        minAmount: 10,
        startTime: '2026-12-01T00:00:00Z',
        endTime: '2026-11-01T00:00:00Z',
      },
    );
    expect([400, 422]).toContain(invertedWindowRes.status);
  });

  test('T2-F12-04 non-existent source account returns 404 or empty trace cleanly', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.ANALYST);

    const res = await session.client.post<Record<string, unknown>>(
      '/api/v1/investigations/trace',
      { sourceAccount: 'NON_EXISTENT_ACCT_404', maxDepth: 3, minAmount: 10 },
    );
    expect([200, 404]).toContain(res.status);
    expect(res.status).toBeLessThan(500);
  });

  test('T2-F12-05 threshold exceeding all transfers returns 200 with zero paths and zero totals', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);
    const tag = makeUniqueRunId('HIGHMIN');

    await session.client.post('/api/v1/transactions', {
      idempotencyKey: tag,
      senderAccountNumber: `${tag}-S`,
      receiverAccountNumber: `${tag}-R`,
      amount: 100,
      currency: 'USD',
      txTimestamp: new Date().toISOString(),
      isSynthetic: true,
    });

    const res = await session.client.post<Record<string, unknown>>(
      '/api/v1/investigations/trace',
      { sourceAccount: `${tag}-S`, maxDepth: 3, minAmount: 99999999 },
    );
    expect(res.status).toBe(200);
    expect(pickArray(res.body, 'paths', 'chains')).toHaveLength(0);
    expect(pickNumber(res.body, 'grossVolume', 'gross_volume') ?? 0).toBe(0);
  });
});
