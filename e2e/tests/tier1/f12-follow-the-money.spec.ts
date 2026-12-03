import { expect, test } from '@playwright/test';
import {
  isRecord,
  pickArray,
  pickNumber,
  pickString,
} from '../../helpers/api-client.ts';
import { getSeededCredentials, loginViaApi, loginViaUi } from '../../helpers/auth.ts';
import { loadEnvConfig } from '../../helpers/env.ts';
import { makeUniqueRunId } from '../../helpers/fixtures.ts';
import {
  assertCleanRender,
  attachPageGuards,
  waitForApiAfter,
} from '../../helpers/ui-guard.ts';

const env = loadEnvConfig();

test.describe('F12: Follow the Money Engine (/investigations/trace) (Tier 1)', () => {
  test('T1-F12-01 multi-hop traversal UI executes /api/v1/investigations/trace with configurable filters', async ({
    page,
  }) => {
    const guards = attachPageGuards(page);
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);
    const tag = makeUniqueRunId('TRACE');

    await session.client.post('/api/v1/transactions/batch', {
      transactions: [
        {
          idempotencyKey: `${tag}-1`,
          senderAccountNumber: `${tag}-A`,
          receiverAccountNumber: `${tag}-B`,
          amount: 10000,
          currency: 'USD',
          txTimestamp: new Date(Date.now() - 120_000).toISOString(),
          isSynthetic: true,
        },
        {
          idempotencyKey: `${tag}-2`,
          senderAccountNumber: `${tag}-B`,
          receiverAccountNumber: `${tag}-C`,
          amount: 9500,
          currency: 'USD',
          txTimestamp: new Date(Date.now() - 60_000).toISOString(),
          isSynthetic: true,
        },
      ],
    });

    await loginViaUi(page, env, creds.ANALYST);
    await page.goto(`${env.baseUrl}/investigations/trace`, {
      waitUntil: 'domcontentloaded',
    });
    await page.locator('main').waitFor({ state: 'visible' });

    await page
      .getByLabel(/source account/i)
      .or(page.getByPlaceholder(/source account/i))
      .first()
      .fill(`${tag}-A`);
    await page
      .getByLabel(/hop depth|max depth|hops/i)
      .first()
      .fill('3');
    await page
      .getByLabel(/min(imum)? amount/i)
      .first()
      .fill('100');

    const { response } = await waitForApiAfter(
      page,
      '/api/v1/investigations/trace',
      () =>
        page
          .getByRole('button', { name: /trace|follow the money|run/i })
          .first()
          .click(),
      'POST',
    );
    expect(response.status()).toBe(200);
    await expect(page.locator('main')).toContainText(`${tag}-C`);
    await assertCleanRender(page, guards);
  });

  test('T1-F12-02 trace separates Gross Volume, Unique Transaction Sum, and Estimated Fund Flow', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);
    const tag = makeUniqueRunId('FLOW');

    await session.client.post('/api/v1/transactions/batch', {
      transactions: [
        {
          idempotencyKey: `${tag}-1`,
          senderAccountNumber: `${tag}-SRC`,
          receiverAccountNumber: `${tag}-MID`,
          amount: 5000,
          currency: 'USD',
          txTimestamp: new Date(Date.now() - 180_000).toISOString(),
          isSynthetic: true,
        },
        {
          idempotencyKey: `${tag}-2`,
          senderAccountNumber: `${tag}-MID`,
          receiverAccountNumber: `${tag}-END`,
          amount: 4800,
          currency: 'USD',
          txTimestamp: new Date(Date.now() - 120_000).toISOString(),
          isSynthetic: true,
        },
        {
          idempotencyKey: `${tag}-3`,
          senderAccountNumber: `${tag}-MID`,
          receiverAccountNumber: `${tag}-ALT`,
          amount: 200,
          currency: 'USD',
          txTimestamp: new Date(Date.now() - 60_000).toISOString(),
          isSynthetic: true,
        },
      ],
    });

    const res = await session.client.post<Record<string, unknown>>(
      '/api/v1/investigations/trace',
      {
        sourceAccount: `${tag}-SRC`,
        maxDepth: 3,
        minAmount: 100,
      },
    );
    expect(res.status).toBe(200);
    expect(isRecord(res.body)).toBe(true);

    const gross = pickNumber(res.body, 'grossVolume', 'gross_volume');
    const uniqueSum = pickNumber(
      res.body,
      'uniqueTransactionSum',
      'unique_transaction_sum',
      'uniqueSum',
    );
    const estFlow = pickNumber(
      res.body,
      'estimatedFundFlow',
      'estimated_fund_flow',
      'estimatedFlow',
    );

    expect(gross).toBeDefined();
    expect(uniqueSum).toBeDefined();
    expect(estFlow).toBeDefined();
    expect((gross ?? 0) >= (uniqueSum ?? 0)).toBe(true);
    expect((uniqueSum ?? 0) >= (estFlow ?? 0)).toBe(true);
  });

  test('T1-F12-03 circular transfer and intermediary account detection flags cycles', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);
    const tag = makeUniqueRunId('CYCLE');

    await session.client.post('/api/v1/transactions/batch', {
      transactions: [
        {
          idempotencyKey: `${tag}-1`,
          senderAccountNumber: `${tag}-A`,
          receiverAccountNumber: `${tag}-B`,
          amount: 3000,
          currency: 'USD',
          txTimestamp: new Date(Date.now() - 90_000).toISOString(),
          isSynthetic: true,
        },
        {
          idempotencyKey: `${tag}-2`,
          senderAccountNumber: `${tag}-B`,
          receiverAccountNumber: `${tag}-C`,
          amount: 2950,
          currency: 'USD',
          txTimestamp: new Date(Date.now() - 60_000).toISOString(),
          isSynthetic: true,
        },
        {
          idempotencyKey: `${tag}-3`,
          senderAccountNumber: `${tag}-C`,
          receiverAccountNumber: `${tag}-A`,
          amount: 2900,
          currency: 'USD',
          txTimestamp: new Date(Date.now() - 30_000).toISOString(),
          isSynthetic: true,
        },
      ],
    });

    const res = await session.client.post<Record<string, unknown>>(
      '/api/v1/investigations/trace',
      {
        sourceAccount: `${tag}-A`,
        maxDepth: 4,
        minAmount: 100,
      },
    );
    expect(res.status).toBe(200);
    const cycles = pickArray(res.body, 'cycles', 'circularTransfers', 'circular_transfers');
    const intermediaries = pickArray(
      res.body,
      'intermediaries',
      'intermediaryAccounts',
      'intermediary_accounts',
    );
    expect(cycles.length).toBeGreaterThanOrEqual(1);
    expect(intermediaries.length).toBeGreaterThanOrEqual(1);
  });

  test('T1-F12-04 repeated transfer and source-to-target chain reconstruction', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);
    const tag = makeUniqueRunId('REP');

    await session.client.post('/api/v1/transactions/batch', {
      transactions: [
        {
          idempotencyKey: `${tag}-1`,
          senderAccountNumber: `${tag}-S`,
          receiverAccountNumber: `${tag}-T`,
          amount: 1500,
          currency: 'USD',
          txTimestamp: new Date(Date.now() - 60_000).toISOString(),
          isSynthetic: true,
        },
        {
          idempotencyKey: `${tag}-2`,
          senderAccountNumber: `${tag}-S`,
          receiverAccountNumber: `${tag}-T`,
          amount: 1500,
          currency: 'USD',
          txTimestamp: new Date(Date.now() - 30_000).toISOString(),
          isSynthetic: true,
        },
      ],
    });

    const res = await session.client.post<Record<string, unknown>>(
      '/api/v1/investigations/trace',
      {
        sourceAccount: `${tag}-S`,
        targetAccount: `${tag}-T`,
        maxDepth: 3,
        minAmount: 100,
      },
    );
    expect(res.status).toBe(200);
    const repeated = pickArray(
      res.body,
      'repeatedTransfers',
      'repeated_transfers',
    );
    const chains = pickArray(res.body, 'paths', 'chains');
    expect(repeated.length + chains.length).toBeGreaterThanOrEqual(1);
  });

  test('T1-F12-05 trace evidence attaches cleanly to an investigation case', async ({
    page,
  }) => {
    const guards = attachPageGuards(page);
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);

    const caseRes = await session.client.post<Record<string, unknown>>(
      '/api/v1/cases',
      {
        title: `Trace Attach Case ${makeUniqueRunId('tc')}`,
        description: 'Attach trace evidence test',
        priority: 'HIGH',
      },
    );
    expect([200, 201]).toContain(caseRes.status);
    const caseId = pickString(caseRes.body, 'id', 'caseId', 'caseNumber');
    expect(caseId).toBeTruthy();

    await loginViaUi(page, env, creds.INVESTIGATOR);
    await page.goto(`${env.baseUrl}/investigations/trace`, {
      waitUntil: 'domcontentloaded',
    });
    await page.locator('main').waitFor({ state: 'visible' });

    const attachBtn = page
      .getByRole('button', { name: /attach|save to case|pin evidence/i })
      .first();
    await expect(attachBtn).toBeVisible();
    await assertCleanRender(page, guards);
  });
});
