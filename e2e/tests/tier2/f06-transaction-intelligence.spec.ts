import { expect, test } from '@playwright/test';
import { getSeededCredentials, loginViaApi, loginViaUi } from '../../helpers/auth.ts';
import { loadEnvConfig } from '../../helpers/env.ts';
import {
  buildStandardTransactionsCsv,
  CSV_INJECTION_PAYLOADS,
  isCsvCellNeutralized,
  makeUniqueRunId,
  parseCsvRows,
} from '../../helpers/fixtures.ts';
import {
  assertCleanRender,
  attachPageGuards,
  waitForApiAfter,
} from '../../helpers/ui-guard.ts';

const env = loadEnvConfig();

test.describe('F06: Transaction Intelligence Edge Cases (Tier 2)', () => {
  test('T2-F06-01 CSV export neutralizes all OWASP CSV injection prefixes', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);
    const tag = makeUniqueRunId('CSVI');

    const ingestStatuses: number[] = [];
    for (let i = 0; i < CSV_INJECTION_PAYLOADS.length; i += 1) {
      const payload = CSV_INJECTION_PAYLOADS[i] as string;
      const res = await session.client.post('/api/v1/transactions', {
        idempotencyKey: `${tag}-${i}`,
        senderAccountNumber: `${tag}-S-${i}`,
        receiverAccountNumber: `${tag}-R-${i}`,
        amount: 100 + i,
        currency: 'USD',
        txTimestamp: new Date().toISOString(),
        isSynthetic: true,
        description: payload,
      });
      expect([200, 201, 400, 422]).toContain(res.status);
      ingestStatuses.push(res.status);
    }
    const acceptedCount = ingestStatuses.filter(
      (s) => s === 200 || s === 201,
    ).length;
    expect(acceptedCount).toBeGreaterThanOrEqual(1);

    const exportRes = await session.client.get(
      '/api/v1/transactions/export-csv',
      { query: { search: tag } },
    );
    expect(exportRes.status).toBe(200);
    const rows = parseCsvRows(exportRes.rawText);
    expect(rows.length).toBeGreaterThanOrEqual(2);
    for (const row of rows.slice(1)) {
      for (const cell of row) {
        expect(
          isCsvCellNeutralized(cell),
          `Unneutralized CSV cell found: ${JSON.stringify(cell)}`,
        ).toBe(true);
      }
    }
  });

  test('T2-F06-02 CSV import rejects or neutralizes formula injection payloads', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);
    const tag = makeUniqueRunId('IMPSEC');

    const maliciousCsv = buildStandardTransactionsCsv([
      {
        senderAccount: `${tag}-S1`,
        receiverAccount: `${tag}-R1`,
        amount: 50,
        description: '=CMD|"/C calc"!A0',
      },
      {
        senderAccount: `${tag}-S2`,
        receiverAccount: `${tag}-R2`,
        amount: 60,
        description: '\t=HYPERLINK("http://evil.example","click")',
      },
    ]);

    const importRes = await session.client.uploadCsv(
      '/api/v1/transactions/import-csv',
      `${tag}.csv`,
      maliciousCsv,
    );
    expect([200, 201, 400, 422]).toContain(importRes.status);

    const exportRes = await session.client.get(
      '/api/v1/transactions/export-csv',
      { query: { search: tag } },
    );
    expect(exportRes.status).toBe(200);
    const rows = parseCsvRows(exportRes.rawText);
    const wasImported = [200, 201].includes(importRes.status);
    expect(rows.length).toBeGreaterThanOrEqual(Number(wasImported) * 3);
    expect(Number(!wasImported) * rows.length).toBeLessThanOrEqual(1);
    for (const row of rows.slice(1)) {
      for (const cell of row) {
        expect(isCsvCellNeutralized(cell)).toBe(true);
      }
    }
  });

  test('T2-F06-03 invalid zero, negative, overflow amount, and invalid currency return 400/422', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);

    const badPayloads = [
      {
        idempotencyKey: makeUniqueRunId('zero'),
        senderAccountNumber: 'VAL-S1',
        receiverAccountNumber: 'VAL-R1',
        amount: 0,
        currency: 'USD',
        txTimestamp: new Date().toISOString(),
      },
      {
        idempotencyKey: makeUniqueRunId('neg'),
        senderAccountNumber: 'VAL-S2',
        receiverAccountNumber: 'VAL-R2',
        amount: -100,
        currency: 'USD',
        txTimestamp: new Date().toISOString(),
      },
      {
        idempotencyKey: makeUniqueRunId('ovf'),
        senderAccountNumber: 'VAL-S3',
        receiverAccountNumber: 'VAL-R3',
        amount: '99999999999999999.99',
        currency: 'USD',
        txTimestamp: new Date().toISOString(),
      },
      {
        idempotencyKey: makeUniqueRunId('curr'),
        senderAccountNumber: 'VAL-S4',
        receiverAccountNumber: 'VAL-R4',
        amount: 50,
        currency: 'XYZ123',
        txTimestamp: new Date().toISOString(),
      },
    ];

    for (const payload of badPayloads) {
      const res = await session.client.post('/api/v1/transactions', payload);
      expect([400, 422]).toContain(res.status);
    }
  });

  test('T2-F06-04 zero-result search renders clean empty state without 500 errors', async ({
    page,
  }) => {
    const guards = attachPageGuards(page);
    const creds = getSeededCredentials();
    await loginViaUi(page, env, creds.ANALYST);
    await page.goto(`${env.baseUrl}/transactions`, { waitUntil: 'domcontentloaded' });
    await page.locator('main').waitFor({ state: 'visible' });

    const searchInput = page
      .getByPlaceholder(/search|account|transaction/i)
      .or(page.getByLabel(/search/i))
      .first();
    const { response } = await waitForApiAfter(
      page,
      '/api/v1/transactions',
      () => searchInput.fill('ACCT-NO-SUCH-999999'),
    );
    expect(response.status()).toBe(200);
    await expect(page.locator('main')).toContainText(/no transactions|no results|empty/i);
    await assertCleanRender(page, guards);
  });

  test('T2-F06-05 binary non-CSV upload rejected with 400/415/422 problem response', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);
    const fakeExe = new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00]);

    const res = await session.client.uploadBinary(
      '/api/v1/transactions/import-csv',
      'malware.exe',
      fakeExe,
      'application/octet-stream',
    );
    expect([400, 415, 422]).toContain(res.status);
  });
});
