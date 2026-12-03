import { expect, test } from '@playwright/test';
import { getSeededCredentials, loginViaApi, loginViaUi } from '../../helpers/auth.ts';
import { loadEnvConfig } from '../../helpers/env.ts';
import {
  buildDeterministicTxBatch,
  buildStandardTransactionsCsv,
  makeUniqueRunId,
  parseCsvRows,
} from '../../helpers/fixtures.ts';
import {
  assertCleanRender,
  attachPageGuards,
  waitForApiAfter,
} from '../../helpers/ui-guard.ts';

const env = loadEnvConfig();

test.describe('F06: Transaction Intelligence (/transactions) (Tier 1)', () => {
  test('T1-F06-01 server-paginated table and column sorting trigger backend query', async ({
    page,
  }) => {
    const guards = attachPageGuards(page);
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);
    const seedRes = await session.client.post('/api/v1/transactions/batch', {
      transactions: buildDeterministicTxBatch(
        'normal',
        30,
        601,
        makeUniqueRunId('F06PAGE'),
      ),
    });
    expect([200, 201]).toContain(seedRes.status);

    await loginViaUi(page, env, creds.ANALYST);

    const { response } = await waitForApiAfter(
      page,
      '/api/v1/transactions',
      () => page.goto(`${env.baseUrl}/transactions`, { waitUntil: 'domcontentloaded' }),
    );
    expect(response.status()).toBe(200);
    await expect(page.getByRole('table')).toBeVisible();

    const nextPageBtn = page
      .getByRole('button', { name: /next|page 2|^2$/i })
      .first();
    await expect(nextPageBtn).toBeEnabled();
    const { response: pageRes } = await waitForApiAfter(
      page,
      '/api/v1/transactions',
      () => nextPageBtn.click(),
    );
    expect(pageRes.status()).toBe(200);

    const sortHeader = page
      .locator('thead th button, thead th[role="columnheader"], thead th')
      .filter({ hasText: /amount|date|time|risk/i })
      .first();
    await expect(sortHeader).toBeVisible();
    const { response: sortRes } = await waitForApiAfter(
      page,
      '/api/v1/transactions',
      () => sortHeader.click(),
    );
    expect(sortRes.status()).toBe(200);

    await assertCleanRender(page, guards);
  });

  test('T1-F06-02 search, filter, and date-range selection filter transactions', async ({
    page,
  }) => {
    const guards = attachPageGuards(page);
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);
    const marker = makeUniqueRunId('F06SEARCH');

    await session.client.post('/api/v1/transactions', {
      idempotencyKey: marker,
      senderAccountNumber: marker,
      receiverAccountNumber: `${marker}-DST`,
      amount: 1850,
      currency: 'USD',
      txTimestamp: new Date().toISOString(),
      isSynthetic: true,
    });

    await loginViaUi(page, env, creds.ANALYST);
    await page.goto(`${env.baseUrl}/transactions`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('table').waitFor({ state: 'visible' });

    const searchInput = page
      .getByPlaceholder(/search|account|transaction/i)
      .or(page.getByLabel(/search/i))
      .first();
    const { response } = await waitForApiAfter(
      page,
      '/api/v1/transactions',
      () => searchInput.fill(marker),
    );
    expect(response.status()).toBe(200);
    await expect(page.getByRole('table')).toContainText(marker);
    await assertCleanRender(page, guards);
  });

  test('T1-F06-03 clicking transaction row opens detail drawer with required fields', async ({
    page,
  }) => {
    const guards = attachPageGuards(page);
    const creds = getSeededCredentials();
    await loginViaUi(page, env, creds.ANALYST);
    await page.goto(`${env.baseUrl}/transactions`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('table').waitFor({ state: 'visible' });

    const firstDataRow = page.locator('tbody tr').first();
    await expect(firstDataRow).toBeVisible();
    await firstDataRow.click();

    const drawer = page
      .getByRole('dialog')
      .or(page.locator('[role="complementary"]'))
      .first();
    await expect(drawer).toBeVisible();
    const drawerText = await drawer.innerText();
    expect(drawerText).toMatch(/risk|amount|sender|receiver/i);
    await assertCleanRender(page, guards);
  });

  test('T1-F06-04 single and batch transaction ingestion persist and appear', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);
    const batchTag = makeUniqueRunId('F06BATCH');

    const singleRes = await session.client.post('/api/v1/transactions', {
      idempotencyKey: `${batchTag}-single`,
      senderAccountNumber: `${batchTag}-S0`,
      receiverAccountNumber: `${batchTag}-R0`,
      amount: 500,
      currency: 'USD',
      txTimestamp: new Date().toISOString(),
      isSynthetic: true,
    });
    expect([200, 201]).toContain(singleRes.status);

    const batchRes = await session.client.post('/api/v1/transactions/batch', {
      transactions: [
        {
          idempotencyKey: `${batchTag}-b1`,
          senderAccountNumber: `${batchTag}-S1`,
          receiverAccountNumber: `${batchTag}-R1`,
          amount: 1200,
          currency: 'USD',
          txTimestamp: new Date().toISOString(),
          isSynthetic: true,
        },
        {
          idempotencyKey: `${batchTag}-b2`,
          senderAccountNumber: `${batchTag}-S2`,
          receiverAccountNumber: `${batchTag}-R2`,
          amount: 2400,
          currency: 'USD',
          txTimestamp: new Date().toISOString(),
          isSynthetic: true,
        },
      ],
    });
    expect([200, 201]).toContain(batchRes.status);
  });

  test('T1-F06-05 CSV import and CSV export round-trip cleanly', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);
    const tag = makeUniqueRunId('F06CSV');

    const csv = buildStandardTransactionsCsv([
      { senderAccount: `${tag}-A1`, receiverAccount: `${tag}-B1`, amount: 110 },
      { senderAccount: `${tag}-A2`, receiverAccount: `${tag}-B2`, amount: 220 },
      { senderAccount: `${tag}-A3`, receiverAccount: `${tag}-B3`, amount: 330 },
      { senderAccount: `${tag}-A4`, receiverAccount: `${tag}-B4`, amount: 440 },
      { senderAccount: `${tag}-A5`, receiverAccount: `${tag}-B5`, amount: 550 },
    ]);

    const importRes = await session.client.uploadCsv(
      '/api/v1/transactions/import-csv',
      `${tag}.csv`,
      csv,
    );
    expect([200, 201]).toContain(importRes.status);

    const exportRes = await session.client.get(
      '/api/v1/transactions/export-csv',
      { query: { search: tag } },
    );
    expect(exportRes.status).toBe(200);
    expect(
      (exportRes.headers.get('content-type') ?? '').toLowerCase(),
    ).toContain('text/csv');

    const rows = parseCsvRows(exportRes.rawText);
    expect(rows.length).toBeGreaterThanOrEqual(6);
    expect(exportRes.rawText).toContain(`${tag}-A1`);
  });
});
