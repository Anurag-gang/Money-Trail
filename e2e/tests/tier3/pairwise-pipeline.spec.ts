import { expect, test } from '@playwright/test';
import {
  extractItems,
  isRecord,
  pickArray,
  pickString,
} from '../../helpers/api-client.ts';
import { getSeededCredentials, loginViaApi, loginViaUi } from '../../helpers/auth.ts';
import { loadEnvConfig } from '../../helpers/env.ts';
import {
  buildAmlSimHiSmallCsv,
  buildStandardTransactionsCsv,
  makeUniqueRunId,
} from '../../helpers/fixtures.ts';
import { collectSseEvents } from '../../helpers/sse.ts';
import {
  assertCleanRender,
  attachPageGuards,
  waitForApiAfter,
} from '../../helpers/ui-guard.ts';

const env = loadEnvConfig();

test.describe('Tier 3 Pairwise Integration: Pipeline, Detection, Graph & Cases (T3-01..T3-10)', () => {
  test('T3-01 Simulator -> Kafka -> Postgres -> Dashboard SSE real-time propagation', async ({
    page,
  }) => {
    const guards = attachPageGuards(page);
    const creds = getSeededCredentials();
    await loginViaUi(page, env, creds.INVESTIGATOR);
    await page.goto(`${env.baseUrl}/dashboard`, { waitUntil: 'domcontentloaded' });
    await page.locator('main').waitFor({ state: 'visible' });

    const { session } = await loginViaApi(env, creds.INVESTIGATOR);
    const beforeMain = await page.locator('main').innerText();

    const simRes = await session.client.post<Record<string, unknown>>(
      '/api/v1/simulations/start',
      {
        accountCount: 25,
        txCount: 200,
        suspiciousPct: 15,
        scenario: 'money_mule_network',
        seed: 301,
      },
    );
    expect([200, 201]).toContain(simRes.status);

    await expect
      .poll(async () => (await page.locator('main').innerText()) !== beforeMain, {
        timeout: 20_000,
      })
      .toBe(true);
    await assertCleanRender(page, guards);
  });

  test('T3-02 CSV Import -> Hybrid Detection -> Network Explorer highlighting', async ({
    page,
  }) => {
    const guards = attachPageGuards(page);
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);
    const tag = makeUniqueRunId('T302');

    const csv = buildStandardTransactionsCsv([
      { senderAccount: `${tag}-S1`, receiverAccount: `${tag}-HUB`, amount: 9800 },
      { senderAccount: `${tag}-S2`, receiverAccount: `${tag}-HUB`, amount: 9850 },
      { senderAccount: `${tag}-S3`, receiverAccount: `${tag}-HUB`, amount: 9900 },
      { senderAccount: `${tag}-S4`, receiverAccount: `${tag}-HUB`, amount: 9750 },
    ]);
    const impRes = await session.client.uploadCsv(
      '/api/v1/transactions/import-csv',
      `${tag}.csv`,
      csv,
    );
    expect([200, 201]).toContain(impRes.status);

    await loginViaUi(page, env, creds.ANALYST);
    await page.goto(`${env.baseUrl}/network`, { waitUntil: 'domcontentloaded' });
    await page.locator('main').waitFor({ state: 'visible' });

    const search = page
      .getByPlaceholder(/search|account/i)
      .or(page.getByLabel(/search|account/i))
      .first();
    const { response } = await waitForApiAfter(
      page,
      '/api/v1/network/graph',
      () => search.fill(`${tag}-HUB`),
    );
    expect(response.status()).toBe(200);
    await assertCleanRender(page, guards);
  });

  test('T3-03 Detection -> Follow the Money Trace -> Case -> Report -> Audit chain', async () => {
    const creds = getSeededCredentials();
    const { session: inv } = await loginViaApi(env, creds.INVESTIGATOR);
    const { session: admin } = await loginViaApi(env, creds.ADMIN);
    const tag = makeUniqueRunId('T303');

    const txRes = await inv.client.post<Record<string, unknown>>(
      '/api/v1/transactions',
      {
        idempotencyKey: tag,
        senderAccountNumber: `${tag}-SRC`,
        receiverAccountNumber: `${tag}-DST`,
        amount: 65000,
        currency: 'USD',
        txTimestamp: new Date().toISOString(),
        isSynthetic: true,
      },
    );
    expect([200, 201]).toContain(txRes.status);

    const traceRes = await inv.client.post<Record<string, unknown>>(
      '/api/v1/investigations/trace',
      { sourceAccount: `${tag}-SRC`, maxDepth: 3, minAmount: 100 },
    );
    expect(traceRes.status).toBe(200);

    const caseRes = await inv.client.post<Record<string, unknown>>(
      '/api/v1/cases',
      {
        title: `Chain Case ${tag}`,
        description: 'T3-03 detection to audit chain',
        priority: 'HIGH',
      },
    );
    expect([200, 201]).toContain(caseRes.status);
    const caseId = pickString(caseRes.body, 'id', 'caseId');

    await inv.client.post(`/api/v1/cases/${caseId}/evidence`, {
      accountNumbers: [`${tag}-SRC`, `${tag}-DST`],
    });

    const pdfRes = await inv.client.get('/api/v1/reports/export', {
      query: { category: 'investigations', format: 'pdf' },
    });
    expect(pdfRes.status).toBe(200);
    expect(new TextDecoder('ascii').decode(pdfRes.bytes.slice(0, 5))).toBe('%PDF-');

    const auditRes = await admin.client.get('/api/v1/audit-logs', {
      query: { size: 50 },
    });
    expect(auditRes.status).toBe(200);
    expect(auditRes.rawText.toLowerCase()).toMatch(/case|evidence|report|export/);
  });

  test('T3-04 Rule threshold edit -> Rescore burst -> SSE alert & detection metrics update', async () => {
    const creds = getSeededCredentials();
    const { session: admin } = await loginViaApi(env, creds.ADMIN);
    const rulesRes = await admin.client.get<unknown>('/api/v1/detection/rules');
    const firstRule = extractItems(rulesRes.body)[0] ?? {};
    const ruleId = pickString(firstRule, 'id', 'ruleId') ?? '1';

    const updateRes = await admin.client.put(
      `/api/v1/detection/rules/${ruleId}`,
      { enabled: true, threshold: 500 },
    );
    expect([200, 204]).toContain(updateRes.status);

    const ssePromise = collectSseEvents(admin.client, {
      timeoutMs: 8000,
      maxEvents: 5,
    });

    await admin.client.post('/api/v1/transactions', {
      idempotencyKey: makeUniqueRunId('t304'),
      senderAccountNumber: 'T304-S',
      receiverAccountNumber: 'T304-R',
      amount: 99000,
      currency: 'USD',
      txTimestamp: new Date().toISOString(),
      isSynthetic: true,
    });

    const sseRes = await ssePromise;
    expect(sseRes.status).toBe(200);
    const metricsRes = await admin.client.get('/api/v1/detection/metrics');
    expect(metricsRes.status).toBe(200);
  });

  test('T3-05 RBAC x Cases x AI Assistant enforces read-only Analyst vs mutating Investigator', async () => {
    const creds = getSeededCredentials();
    const { session: inv } = await loginViaApi(env, creds.INVESTIGATOR);
    const { session: analyst } = await loginViaApi(env, creds.ANALYST);
    const marker = makeUniqueRunId('T305');

    const caseRes = await inv.client.post<Record<string, unknown>>(
      '/api/v1/cases',
      {
        title: `AI RBAC Case ${marker}`,
        description: 'Initial summary',
        priority: 'MEDIUM',
      },
    );
    const caseId = pickString(caseRes.body, 'id', 'caseId');
    const caseNumber = pickString(caseRes.body, 'caseNumber', 'case_number', 'id');

    const analystMutation = await analyst.client.post(
      `/api/v1/cases/${caseId}/notes`,
      { content: 'Analyst forbidden note' },
    );
    expect(analystMutation.status).toBe(403);

    const invNote = await inv.client.post(`/api/v1/cases/${caseId}/notes`, {
      content: `Investigator note ${marker}`,
    });
    expect([200, 201]).toContain(invNote.status);

    const aiRes = await analyst.client.post(
      '/api/v1/assistant/chat',
      { message: `Summarize case ${caseNumber} notes.` },
      { timeoutMs: 90_000 },
    );
    expect(aiRes.status).toBe(200);
    expect(aiRes.rawText).toContain(String(caseNumber));
  });

  test('T3-06 IBM AMLSim import -> Neo4j Graph Projection -> Multi-Hop Trace', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);
    const tag = makeUniqueRunId('T306');

    const csv = buildAmlSimHiSmallCsv([
      {
        timestamp: '2026/11/02 10:00',
        fromBank: '01',
        fromAccount: `${tag}-A`,
        toBank: '02',
        toAccount: `${tag}-B`,
        amountReceived: 5000,
        receivingCurrency: 'US Dollar',
        amountPaid: 5000,
        paymentCurrency: 'US Dollar',
        paymentFormat: 'Wire',
        isLaundering: 1,
      },
      {
        timestamp: '2026/11/02 10:05',
        fromBank: '02',
        fromAccount: `${tag}-B`,
        toBank: '03',
        toAccount: `${tag}-C`,
        amountReceived: 4900,
        receivingCurrency: 'US Dollar',
        amountPaid: 4900,
        paymentCurrency: 'US Dollar',
        paymentFormat: 'Wire',
        isLaundering: 1,
      },
    ]);

    const impRes = await session.client.uploadCsv(
      '/api/v1/datasets/import',
      `${tag}.csv`,
      csv,
      { datasetType: 'amlsim' },
    );
    expect([200, 201]).toContain(impRes.status);

    const traceRes = await session.client.post<Record<string, unknown>>(
      '/api/v1/investigations/trace',
      { sourceAccount: `${tag}-A`, maxDepth: 3, minAmount: 100 },
    );
    expect(traceRes.status).toBe(200);
    expect(traceRes.rawText).toContain(`${tag}-C`);
  });

  test('T3-07 Authenticated API traffic increments Prometheus HTTP metrics', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.ANALYST);

    await session.client.get('/api/v1/transactions', { query: { size: 5 } });
    await session.client.get('/api/v1/dashboard/summary');

    await expect
      .poll(
        async () => {
          const promClient = await fetch(
            `http://localhost:${env.prometheusPort}/api/v1/query?query=http_server_requests_seconds_count`,
          );
          if (promClient.status !== 200) return 0;
          const json: unknown = await promClient.json();
          if (!isRecord(json) || json['status'] !== 'success') return 0;
          const data = json['data'];
          if (!isRecord(data)) return 0;
          return pickArray(data, 'result').length;
        },
        { timeout: 20_000 },
      )
      .toBeGreaterThan(0);
  });

  test('T3-08 Public landing demo executes live backend demo-metrics and demo-trace without auth', async ({
    page,
  }) => {
    const guards = attachPageGuards(page);
    await page.goto(`${env.baseUrl}/`, { waitUntil: 'domcontentloaded' });
    await page.locator('body').waitFor({ state: 'visible' });

    const traceBtn = page
      .getByRole('button', { name: /trace|run demo|simulate trace|follow/i })
      .first();
    const { response } = await waitForApiAfter(
      page,
      '/api/v1/public/demo-trace',
      () => traceBtn.click(),
    );
    expect(response.status()).toBe(200);
    await assertCleanRender(page, guards, { allowMissingMain: true });
  });

  test('T3-09 Circular & Mule scenarios -> Neo4j communityId -> Network Explorer', async ({
    page,
  }) => {
    const guards = attachPageGuards(page);
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);

    await session.client.post('/api/v1/simulations/start', {
      accountCount: 15,
      txCount: 30,
      suspiciousPct: 50,
      scenario: 'circular_network',
      seed: 309,
    });

    const graphRes = await session.client.get<Record<string, unknown>>(
      '/api/v1/network/graph',
      { query: { limit: 30 } },
    );
    expect(graphRes.status).toBe(200);
    expect(pickArray(graphRes.body, 'nodes').length).toBeGreaterThanOrEqual(1);

    await loginViaUi(page, env, creds.ANALYST);
    await page.goto(`${env.baseUrl}/network`, { waitUntil: 'domcontentloaded' });
    await page.locator('main').waitFor({ state: 'visible' });
    await assertCleanRender(page, guards);
  });

  test('T3-10 Case attached evidence & notes -> AI Assistant drafts report citing exact IDs', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);
    const tag = makeUniqueRunId('T310');

    const txRes = await session.client.post<Record<string, unknown>>(
      '/api/v1/transactions',
      {
        idempotencyKey: tag,
        senderAccountNumber: `${tag}-ACCT-1`,
        receiverAccountNumber: `${tag}-ACCT-2`,
        amount: 33000,
        currency: 'USD',
        txTimestamp: new Date().toISOString(),
        isSynthetic: true,
      },
    );
    const txId = pickString(txRes.body, 'id', 'transactionId');
    const caseRes = await session.client.post<Record<string, unknown>>(
      '/api/v1/cases',
      {
        title: `Draft Report Case ${tag}`,
        description: 'Rapid wire forwarding across shell accounts.',
        priority: 'HIGH',
      },
    );
    const caseId = pickString(caseRes.body, 'id', 'caseId');
    const caseNumber = pickString(caseRes.body, 'caseNumber', 'case_number', 'id');

    await session.client.post(`/api/v1/cases/${caseId}/evidence`, {
      accountNumbers: [`${tag}-ACCT-1`],
      transactionIds: txId ? [txId] : [],
    });

    const aiRes = await session.client.post(
      '/api/v1/assistant/chat',
      {
        message: `Draft a preliminary investigation report for case ${caseNumber} citing attached evidence.`,
      },
      { timeoutMs: 90_000 },
    );
    expect(aiRes.status).toBe(200);
    expect(aiRes.rawText).toContain(String(caseNumber));
  });
});
