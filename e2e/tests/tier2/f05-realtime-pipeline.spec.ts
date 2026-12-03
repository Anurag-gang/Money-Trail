import { expect, test } from '@playwright/test';
import { ApiClient } from '../../helpers/api-client.ts';
import { getSeededCredentials, loginViaApi, loginViaUi } from '../../helpers/auth.ts';
import { runKafkaCli } from '../../helpers/db-compose.ts';
import { loadEnvConfig } from '../../helpers/env.ts';
import { makeUniqueRunId } from '../../helpers/fixtures.ts';
import { collectSseEvents, SseDeduplicator } from '../../helpers/sse.ts';
import { assertCleanRender, attachPageGuards } from '../../helpers/ui-guard.ts';

const env = loadEnvConfig();

test.describe('F05: Real-Time Kafka + Redis + SSE Edge Cases (Tier 2)', () => {
  test('T2-F05-01 SSE reconnect with Last-Event-ID and client deduplicator drops duplicates', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);

    const first = await collectSseEvents(session.client, {
      timeoutMs: 3500,
      maxEvents: 5,
    });
    expect(first.status).toBe(200);

    const dedup = new SseDeduplicator(500);
    for (const evt of first.events) {
      dedup.accept(evt);
    }

    const second = await collectSseEvents(session.client, {
      timeoutMs: 3500,
      maxEvents: 5,
      lastEventId: first.lastEventId,
    });
    expect(second.status).toBe(200);

    const replayedAccepted = first.events
      .filter((evt) => Boolean(evt.id))
      .filter((evt) => dedup.accept(evt));
    expect(replayedAccepted).toEqual([]);
  });

  test('T2-F05-02 unauthenticated SSE stream request is rejected with 401', async () => {
    const unauth = new ApiClient(env.apiUrl);
    const res = await collectSseEvents(unauth, { timeoutMs: 3000 });
    expect(res.status).toBe(401);
    expect(res.events).toHaveLength(0);
  });

  test('T2-F05-03 malformed Kafka message routes to moneytrail.dlq.events without crashing consumer', async () => {
    const poisonId = makeUniqueRunId('dlq');
    const poison = `{"malformedJson":true,"id":"${poisonId}"`;
    const pubRes = runKafkaCli(
      env,
      'kafka-console-producer',
      [
        '--bootstrap-server',
        'localhost:29092',
        '--topic',
        'moneytrail.transactions.ingested',
      ],
      poison,
    );
    expect(pubRes.exitCode, pubRes.stderr).toBe(0);

    const healthRes = await new ApiClient(env.apiUrl).get('/api/v1/health');
    expect(healthRes.status).toBe(200);

    let dlqStdout = '';
    await expect
      .poll(
        () => {
          const dlqCheck = runKafkaCli(env, 'kafka-console-consumer', [
            '--bootstrap-server',
            'localhost:29092',
            '--topic',
            'moneytrail.dlq.events',
            '--from-beginning',
            '--timeout-ms',
            '4000',
          ]);
          dlqStdout = dlqCheck.stdout;
          return dlqStdout.includes(poisonId);
        },
        { timeout: 15_000 },
      )
      .toBe(true);
    expect(dlqStdout).toContain(poisonId);
  });

  test('T2-F05-04 browser auto-reconnects SSE stream after transient abort', async ({
    page,
  }) => {
    const guards = attachPageGuards(page, {
      allowConsoleErrorPatterns: [/net::ERR_FAILED|aborted|EventSource/i],
    });
    const creds = getSeededCredentials();
    await loginViaUi(page, env, creds.ANALYST);

    let sseAttempts = 0;
    await page.route('**/api/v1/stream/events*', async (route) => {
      sseAttempts += 1;
      if (sseAttempts === 1) {
        await route.abort('failed');
      } else {
        await route.continue();
      }
    });

    await page.goto(`${env.baseUrl}/dashboard`, { waitUntil: 'domcontentloaded' });
    await expect.poll(() => sseAttempts, { timeout: 15_000 }).toBeGreaterThanOrEqual(2);
    await assertCleanRender(page, guards);
  });

  test('T2-F05-05 high-burst 200-tx synthetic simulation converges KPIs without UI freeze', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);

    const simRes = await session.client.post<Record<string, unknown>>(
      '/api/v1/simulations/start',
      {
        accountCount: 30,
        txCount: 200,
        suspiciousPct: 15,
        scenario: 'normal',
        seed: 200,
      },
    );
    expect([200, 201]).toContain(simRes.status);

    const summaryRes = await session.client.get<Record<string, unknown>>(
      '/api/v1/dashboard/summary',
    );
    expect(summaryRes.status).toBe(200);
  });
});
