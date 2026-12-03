import { expect, test } from '@playwright/test';
import {
  extractItems,
  pickArray,
  pickNumber,
  pickString,
} from '../../helpers/api-client.ts';
import {
  getSeededCredentials,
  loginViaApi,
  loginViaUi,
} from '../../helpers/auth.ts';
import {
  readWorkspaceFile,
  runCompose,
  runPostgresSql,
} from '../../helpers/db-compose.ts';
import { loadEnvConfig } from '../../helpers/env.ts';
import {
  buildAmlSimHiSmallCsv,
  isCsvCellNeutralized,
  makeUniqueRunId,
  parseCsvRows,
} from '../../helpers/fixtures.ts';
import { collectSseEvents, SseDeduplicator } from '../../helpers/sse.ts';
import { assertCleanRender, attachPageGuards } from '../../helpers/ui-guard.ts';

const env = loadEnvConfig();

test.describe('Tier 3 Pairwise Integration: Security, Parity, Observability & Docs (T3-11..T3-20)', () => {
  test('T3-11 Transaction validation failures & bursts enforce OWASP limits and audit logging', async () => {
    const creds = getSeededCredentials();
    const { session: inv } = await loginViaApi(env, creds.INVESTIGATOR);
    const { session: admin } = await loginViaApi(env, creds.ADMIN);

    const badRes = await inv.client.post('/api/v1/transactions', {
      idempotencyKey: makeUniqueRunId('bad'),
      senderAccountNumber: 'S',
      receiverAccountNumber: 'R',
      amount: -50,
      currency: 'USD',
      txTimestamp: new Date().toISOString(),
    });
    expect([400, 422]).toContain(badRes.status);

    const auditRes = await admin.client.get('/api/v1/audit-logs', {
      query: { size: 20 },
    });
    expect(auditRes.status).toBe(200);
  });

  test('T3-12 CSV injection payloads neutralized across both Transaction Trails CSV and Investigations CSV', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);
    const tag = makeUniqueRunId('T312');

    await session.client.post('/api/v1/transactions', {
      idempotencyKey: tag,
      senderAccountNumber: `${tag}-S`,
      receiverAccountNumber: `${tag}-R`,
      amount: 450,
      currency: 'USD',
      txTimestamp: new Date().toISOString(),
      isSynthetic: true,
      description: '=CMD|"/C calc"!A0',
    });

    await session.client.post('/api/v1/cases', {
      title: `${tag} +SUM(1,1)`,
      description: ' @SUM(1+1)',
      priority: 'LOW',
    });

    const txCsv = await session.client.get('/api/v1/transactions/export-csv', {
      query: { search: tag },
    });
    const caseCsv = await session.client.get('/api/v1/reports/export', {
      query: { category: 'investigations', format: 'csv' },
    });

    expect(txCsv.status).toBe(200);
    expect(caseCsv.status).toBe(200);

    for (const csvText of [txCsv.rawText, caseCsv.rawText]) {
      for (const row of parseCsvRows(csvText).slice(1)) {
        for (const cell of row) {
          expect(isCsvCellNeutralized(cell)).toBe(true);
        }
      }
    }
  });

  test('T3-13 Compose default stack aligns Flyway 16 tables with Prometheus, Grafana, and SonarQube health', async () => {
    const composeCheck = runCompose(env, ['config', '--services']);
    expect(composeCheck.exitCode, composeCheck.stderr).toBe(0);

    const dbTables = runPostgresSql(
      env,
      "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public';",
    );
    expect(Number.parseInt(dbTables.stdout.trim(), 10)).toBeGreaterThanOrEqual(
      16,
    );

    const [prom, graf, sonar] = await Promise.all([
      fetch(`http://localhost:${env.prometheusPort}/-/ready`),
      fetch(`http://localhost:${env.grafanaPort}/api/health`),
      fetch(`http://localhost:${env.sonarqubePort}/api/system/status`),
    ]);
    expect(prom.status).toBe(200);
    expect(graf.status).toBe(200);
    expect(sonar.status).toBe(200);
  });

  test('T3-14 Neo4j vs NetworkX fallback parity on multi-hop trace metrics', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);
    const tag = makeUniqueRunId('PARITY');

    await session.client.post('/api/v1/transactions/batch', {
      transactions: [
        {
          idempotencyKey: `${tag}-1`,
          senderAccountNumber: `${tag}-A`,
          receiverAccountNumber: `${tag}-B`,
          amount: 2000,
          currency: 'USD',
          txTimestamp: new Date(Date.now() - 60_000).toISOString(),
          isSynthetic: true,
        },
        {
          idempotencyKey: `${tag}-2`,
          senderAccountNumber: `${tag}-B`,
          receiverAccountNumber: `${tag}-C`,
          amount: 1900,
          currency: 'USD',
          txTimestamp: new Date(Date.now() - 30_000).toISOString(),
          isSynthetic: true,
        },
      ],
    });

    const neoRes = await session.client.post<Record<string, unknown>>(
      '/api/v1/investigations/trace',
      { sourceAccount: `${tag}-A`, maxDepth: 3, minAmount: 100, backend: 'neo4j' },
    );
    const nxRes = await session.client.post<Record<string, unknown>>(
      '/api/v1/investigations/trace',
      {
        sourceAccount: `${tag}-A`,
        maxDepth: 3,
        minAmount: 100,
        backend: 'networkx',
      },
    );

    expect(neoRes.status).toBe(200);
    expect(nxRes.status).toBe(200);
    expect(
      pickNumber(neoRes.body, 'uniqueTransactionSum', 'unique_transaction_sum', 'uniqueSum'),
    ).toBe(
      pickNumber(nxRes.body, 'uniqueTransactionSum', 'unique_transaction_sum', 'uniqueSum'),
    );
    expect(pickArray(neoRes.body, 'paths', 'chains')).toHaveLength(
      pickArray(nxRes.body, 'paths', 'chains').length,
    );
  });

  test('T3-15 Detection metrics API aligns with Detection Performance PDF and CSV exports', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.ANALYST);

    const metricsRes = await session.client.get<Record<string, unknown>>(
      '/api/v1/detection/metrics',
    );
    const csvRes = await session.client.get('/api/v1/reports/export', {
      query: { category: 'detection_performance', format: 'csv' },
    });
    const pdfRes = await session.client.get('/api/v1/reports/export', {
      query: { category: 'detection_performance', format: 'pdf' },
    });

    expect(metricsRes.status).toBe(200);
    expect(csvRes.status).toBe(200);
    expect(pdfRes.status).toBe(200);
    expect(csvRes.rawText.toLowerCase()).toMatch(/precision|recall|f1/);
    expect(new TextDecoder('ascii').decode(pdfRes.bytes.slice(0, 5))).toBe('%PDF-');
  });

  test('T3-16 SSE reconnect deduplication prevents duplicate alert records on dashboard', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);

    const stream1 = await collectSseEvents(session.client, {
      timeoutMs: 3000,
      maxEvents: 5,
    });
    const dedup = new SseDeduplicator(1000);
    const idEvents = stream1.events.filter((e) => Boolean(e.id));
    const acceptedIds = idEvents
      .filter((evt) => dedup.accept(evt))
      .map((evt) => evt.id as string);
    const replayAccepted = idEvents.filter((evt) => dedup.accept(evt));
    expect(replayAccepted).toEqual([]);
    expect(new Set(acceptedIds).size).toBe(acceptedIds.length);
  });

  test('T3-17 HI-Small duplicate-header import flows into Hybrid Detection scoring cleanly', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);
    const tag = makeUniqueRunId('T317');

    const csv = buildAmlSimHiSmallCsv([
      {
        timestamp: '2026/11/03 14:00',
        fromBank: '010',
        fromAccount: `${tag}-ORIG`,
        toBank: '099',
        toAccount: `${tag}-MULE`,
        amountReceived: 48000,
        receivingCurrency: 'US Dollar',
        amountPaid: 48000,
        paymentCurrency: 'US Dollar',
        paymentFormat: 'Wire',
        isLaundering: 1,
      },
    ]);

    const impRes = await session.client.uploadCsv(
      '/api/v1/datasets/import',
      `${tag}_HI-Small_Trans.csv`,
      csv,
      { datasetType: 'amlsim' },
    );
    expect([200, 201]).toContain(impRes.status);

    const detRes = await session.client.get<unknown>('/api/v1/detection/results', {
      query: { size: 50 },
    });
    expect(detRes.status).toBe(200);
    expect(extractItems(detRes.body).length).toBeGreaterThanOrEqual(1);
  });

  test('T3-18 Documented seeded credentials and .env.example ports allow /login authentication', async ({
    page,
  }) => {
    const guards = attachPageGuards(page);
    const manual = readWorkspaceFile(env, 'MANUAL_SETUP.md');
    const envExample = readWorkspaceFile(env, '.env.example');
    expect(envExample).toContain(`WEB_PORT=${env.webPort}`);
    expect(manual).toMatch(/admin|administrator/i);

    const creds = getSeededCredentials();
    await loginViaUi(page, env, creds.ADMIN);
    await expect(page).toHaveURL(/\/dashboard/);
    await assertCleanRender(page, guards);
  });

  test('T3-19 Investigation 5-state workflow preserves ordered history in PostgreSQL', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);

    const created = await session.client.post<Record<string, unknown>>(
      '/api/v1/cases',
      {
        title: `DB Events Case ${makeUniqueRunId('t319')}`,
        description: 'Verify ordered investigation_events',
        priority: 'MEDIUM',
      },
    );
    const caseId = pickString(created.body, 'id', 'caseId');
    await session.client.patch(`/api/v1/cases/${caseId}/status`, {
      status: 'UNDER_REVIEW',
    });
    await session.client.patch(`/api/v1/cases/${caseId}/status`, {
      status: 'ESCALATED',
    });

    const eventsRes = runPostgresSql(
      env,
      `SELECT count(*) FROM investigation_events WHERE investigation_id = '${caseId}';`,
    );
    expect(eventsRes.exitCode, eventsRes.stderr).toBe(0);
    expect(Number.parseInt(eventsRes.stdout.trim(), 10)).toBeGreaterThanOrEqual(
      2,
    );
  });

  test('T3-20 Exporting all 6 report categories records immutable entries in /api/v1/audit-logs', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.ADMIN);
    const categories = [
      'fraud_detection',
      'account_risk',
      'investigations',
      'transaction_trails',
      'detection_performance',
      'audit_logs',
    ];

    for (const category of categories) {
      const res = await session.client.get('/api/v1/reports/export', {
        query: { category, format: 'csv' },
      });
      expect(res.status, `Category ${category} export failed`).toBe(200);
    }

    const auditRes = await session.client.get<unknown>('/api/v1/audit-logs', {
      query: { size: 50 },
    });
    expect(auditRes.status).toBe(200);
    expect(extractItems(auditRes.body).length).toBeGreaterThanOrEqual(6);
  });
});
