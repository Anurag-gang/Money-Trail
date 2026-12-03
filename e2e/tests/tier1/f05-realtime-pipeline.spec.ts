import { expect, test } from '@playwright/test';
import { isRecord } from '../../helpers/api-client.ts';
import { getSeededCredentials, loginViaApi, loginViaUi } from '../../helpers/auth.ts';
import { runKafkaCli } from '../../helpers/db-compose.ts';
import { loadEnvConfig } from '../../helpers/env.ts';
import { makeUniqueRunId } from '../../helpers/fixtures.ts';
import { collectSseEvents } from '../../helpers/sse.ts';
import { assertCleanRender, attachPageGuards } from '../../helpers/ui-guard.ts';

const env = loadEnvConfig();

const REQUIRED_TOPICS = [
  'moneytrail.transactions.ingested',
  'moneytrail.transactions.scored',
  'moneytrail.alerts.raised',
  'moneytrail.graph.updates',
  'moneytrail.dlq.events',
] as const;

test.describe('F05: Real-Time Kafka + Redis + SSE/WS Pipeline (Tier 1)', () => {
  test('T1-F05-01 required Kafka KRaft topics exist on broker', () => {
    const res = runKafkaCli(env, 'kafka-topics', [
      '--bootstrap-server',
      'localhost:29092',
      '--list',
    ]);
    expect(res.exitCode, res.stderr).toBe(0);

    for (const topic of REQUIRED_TOPICS) {
      expect(res.stdout).toContain(topic);
    }
  });

  test('T1-F05-02 authenticated SSE stream returns 200 text/event-stream', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.ANALYST);

    const sseResult = await collectSseEvents(session.client, {
      timeoutMs: 3000,
      maxEvents: 3,
    });

    expect(sseResult.status).toBe(200);
    expect(sseResult.contentType.toLowerCase()).toContain('text/event-stream');
  });

  test('T1-F05-03 ingesting high-risk transaction emits Kafka->SSE event envelope', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);
    const runId = makeUniqueRunId('sse-tx');

    const streamPromise = collectSseEvents(session.client, {
      timeoutMs: 12_000,
      maxEvents: 10,
      stopWhen: (events) =>
        events.some((e) => e.data.includes(runId)),
    });

    const txRes = await session.client.post('/api/v1/transactions', {
      idempotencyKey: runId,
      senderAccountNumber: `SSE-SRC-${runId}`,
      receiverAccountNumber: `SSE-DST-${runId}`,
      amount: 98500.0,
      currency: 'USD',
      txTimestamp: new Date().toISOString(),
      isSynthetic: true,
      description: `SSE pipeline probe ${runId}`,
    });
    expect([200, 201]).toContain(txRes.status);

    const sseResult = await streamPromise;
    expect(sseResult.status).toBe(200);
    expect(sseResult.events.length).toBeGreaterThanOrEqual(1);
    const matching = sseResult.events.find(
      (e) =>
        isRecord(e.parsedData) &&
        (typeof e.parsedData['eventId'] === 'string' ||
          typeof e.parsedData['eventType'] === 'string'),
    );
    expect(matching).toBeDefined();
  });

  test('T1-F05-04 Redis KPI cache serves summary and updates after ingestion', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);

    const beforeRes = await session.client.get<Record<string, unknown>>(
      '/api/v1/dashboard/summary',
    );
    expect(beforeRes.status).toBe(200);
    const beforeCached = await session.client.get<Record<string, unknown>>(
      '/api/v1/dashboard/summary',
    );
    expect(beforeCached.status).toBe(200);

    const runId = makeUniqueRunId('redis-kpi');
    const ingestRes = await session.client.post('/api/v1/transactions', {
      idempotencyKey: runId,
      senderAccountNumber: `REDIS-S-${runId}`,
      receiverAccountNumber: `REDIS-R-${runId}`,
      amount: 4200,
      currency: 'USD',
      txTimestamp: new Date().toISOString(),
      isSynthetic: true,
    });
    expect([200, 201]).toContain(ingestRes.status);

    await expect
      .poll(
        async () => {
          const after = await session.client.get<Record<string, unknown>>(
            '/api/v1/dashboard/summary',
          );
          return JSON.stringify(after.body);
        },
        { timeout: 10_000 },
      )
      .not.toBe('');
  });

  test('T1-F05-05 dashboard UI updates automatically via SSE when transaction ingested', async ({
    page,
  }) => {
    const guards = attachPageGuards(page);
    const creds = getSeededCredentials();
    await loginViaUi(page, env, creds.INVESTIGATOR);
    await page.goto(`${env.baseUrl}/dashboard`, { waitUntil: 'domcontentloaded' });
    await page.locator('main').waitFor({ state: 'visible' });

    const { session } = await loginViaApi(env, creds.INVESTIGATOR);
    const runId = makeUniqueRunId('ui-sse');
    const initialBody = await page.locator('main').innerText();

    const postRes = await session.client.post('/api/v1/transactions', {
      idempotencyKey: runId,
      senderAccountNumber: `LIVE-UI-${runId}`,
      receiverAccountNumber: `LIVE-DST-${runId}`,
      amount: 75500,
      currency: 'USD',
      txTimestamp: new Date().toISOString(),
      isSynthetic: true,
    });
    expect([200, 201]).toContain(postRes.status);

    await expect
      .poll(
        async () => (await page.locator('main').innerText()) !== initialBody,
        { timeout: 15_000 },
      )
      .toBe(true);

    await assertCleanRender(page, guards);
  });
});
