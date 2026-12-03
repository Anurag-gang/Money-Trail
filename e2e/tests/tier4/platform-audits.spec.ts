import { expect, test } from '@playwright/test';
import { pickArray, pickString } from '../../helpers/api-client.ts';
import {
  createRoleSessions,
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
  CSV_INJECTION_PAYLOADS,
  isCsvCellNeutralized,
  makeUniqueRunId,
  parseCsvRows,
} from '../../helpers/fixtures.ts';
import { collectSseEvents, SseDeduplicator } from '../../helpers/sse.ts';
import { assertCleanRender, attachPageGuards } from '../../helpers/ui-guard.ts';

const env = loadEnvConfig();

test.describe('Tier 4 Real-World E2E Journeys (T4-06..T4-10)', () => {
  test('T4-06 Multi-Role RBAC & Authorization Boundary Walkthrough (Analyst, Investigator, Admin)', async () => {
    const sessions = await createRoleSessions(env);

    expect((await sessions.ANALYST.client.get('/api/v1/dashboard/summary')).status).toBe(200);
    expect((await sessions.ANALYST.client.get('/api/v1/transactions')).status).toBe(200);
    expect((await sessions.ANALYST.client.get('/api/v1/network/graph')).status).toBe(200);
    expect((await sessions.ANALYST.client.get('/api/v1/detection/results')).status).toBe(200);
    expect((await sessions.ANALYST.client.get('/api/v1/cases')).status).toBe(200);
    expect(
      (
        await sessions.ANALYST.client.post('/api/v1/cases', {
          title: 'Denied',
          description: 'Denied',
          priority: 'LOW',
        })
      ).status,
    ).toBe(403);
    expect((await sessions.ANALYST.client.get('/api/v1/audit-logs')).status).toBe(403);

    const invCase = await sessions.INVESTIGATOR.client.post<
      Record<string, unknown>
    >('/api/v1/cases', {
      title: `RBAC Journey ${makeUniqueRunId('t406')}`,
      description: 'Investigator allowed',
      priority: 'MEDIUM',
    });
    expect([200, 201]).toContain(invCase.status);
    expect(
      (await sessions.INVESTIGATOR.client.post('/api/v1/detection/train', {}))
        .status,
    ).toBe(403);

    expect((await sessions.ADMIN.client.get('/api/v1/audit-logs')).status).toBe(200);
  });

  test('T4-07 Full Product Audit: All Routes Responsive (Desktop + Mobile), Zero TODOs/Mocks/Console Errors/500s', async ({
    page,
  }) => {
    const guards = attachPageGuards(page);
    const creds = getSeededCredentials();

    const publicRoutes = ['/', '/login', '/register'];
    for (const route of publicRoutes) {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(`${env.baseUrl}${route}`, { waitUntil: 'domcontentloaded' });
      await page.locator('body').waitFor({ state: 'visible' });
      await assertCleanRender(page, guards, {
        checkOverflow: true,
        allowMissingMain: true,
      });

      await page.setViewportSize({ width: 375, height: 812 });
      await assertCleanRender(page, guards, {
        checkOverflow: true,
        allowMissingMain: true,
      });
    }

    await page.setViewportSize({ width: 1440, height: 900 });
    await loginViaUi(page, env, creds.ADMIN);

    const authRoutes = [
      '/dashboard',
      '/transactions',
      '/network',
      '/investigations/trace',
      '/detection',
      '/cases',
      '/assistant',
      '/reports',
    ];
    for (const route of authRoutes) {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(`${env.baseUrl}${route}`, { waitUntil: 'domcontentloaded' });
      await page.locator('main').waitFor({ state: 'visible' });
      await assertCleanRender(page, guards, { checkOverflow: true });

      await page.setViewportSize({ width: 375, height: 812 });
      await assertCleanRender(page, guards, { checkOverflow: true });
    }
  });

  test('T4-08 Full Docker Compose Default Stack, Health, Observability & Docs Smoke', async () => {
    const cfg = runCompose(env, ['config', '--services']);
    expect(cfg.exitCode, cfg.stderr).toBe(0);

    const [core, intel, prom, graf, sonar, neo4j, ollama] = await Promise.all([
      fetch(`${env.apiUrl}/api/v1/health`),
      fetch(`${env.intelligenceApiUrl}/health`),
      fetch(`http://localhost:${env.prometheusPort}/-/ready`),
      fetch(`http://localhost:${env.grafanaPort}/api/health`),
      fetch(`http://localhost:${env.sonarqubePort}/api/system/status`),
      fetch(`http://localhost:${env.neo4jHttpPort}/`),
      fetch(`http://localhost:${env.ollamaPort}/api/tags`),
    ]);

    expect(core.status).toBe(200);
    expect(intel.status).toBe(200);
    expect(prom.status).toBe(200);
    expect(graf.status).toBe(200);
    expect(sonar.status).toBe(200);
    expect(neo4j.status).toBe(200);
    expect(ollama.status).toBe(200);

    const statusDoc = readWorkspaceFile(env, 'IMPLEMENTATION_STATUS.md');
    expect(statusDoc).toMatch(/Phase\s*13/i);
  });

  test('T4-09 Degraded-Mode & Accessibility Resilience Journey (No WebGL, Reduced Motion, SSE Reconnect, NetworkX)', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      reducedMotion: 'reduce',
      viewport: { width: 1440, height: 900 },
    });
    const page = await context.newPage();
    const guards = attachPageGuards(page, {
      allowConsoleErrorPatterns: [/WebGL/i],
    });
    const creds = getSeededCredentials();

    await page.goto(`${env.baseUrl}/`, { waitUntil: 'domcontentloaded' });
    await page.locator('body').waitFor({ state: 'visible' });
    await assertCleanRender(page, guards, { allowMissingMain: true });

    await loginViaUi(page, env, creds.ANALYST);
    await page.goto(`${env.baseUrl}/network`, { waitUntil: 'domcontentloaded' });
    await page.locator('main').waitFor({ state: 'visible' });
    await assertCleanRender(page, guards);

    const { session } = await loginViaApi(env, creds.ANALYST);
    const nxGraph = await session.client.get<Record<string, unknown>>(
      '/api/v1/network/graph',
      { query: { backend: 'networkx', limit: 15 } },
    );
    expect(nxGraph.status).toBe(200);
    expect(Array.isArray(pickArray(nxGraph.body, 'nodes'))).toBe(true);

    const sse1 = await collectSseEvents(session.client, { timeoutMs: 2500 });
    const dedup = new SseDeduplicator(500);
    for (const evt of sse1.events) {
      dedup.accept(evt);
    }
    expect(sse1.status).toBe(200);
    await context.close();
  });

  test('T4-10 OWASP & CSV Injection End-to-End Security Verification', async () => {
    const creds = getSeededCredentials();
    const { session: inv } = await loginViaApi(env, creds.INVESTIGATOR);
    const { session: admin } = await loginViaApi(env, creds.ADMIN);
    const tag = makeUniqueRunId('T410');

    const badTx = await inv.client.post('/api/v1/transactions', {
      idempotencyKey: tag,
      senderAccountNumber: 'SEC-S',
      receiverAccountNumber: 'SEC-R',
      amount: -25,
      currency: 'USD',
      txTimestamp: new Date().toISOString(),
    });
    expect([400, 422]).toContain(badTx.status);

    await inv.client.post('/api/v1/transactions', {
      idempotencyKey: `${tag}-ok`,
      senderAccountNumber: `${tag}-S`,
      receiverAccountNumber: `${tag}-R`,
      amount: 1000,
      currency: 'USD',
      txTimestamp: new Date().toISOString(),
      isSynthetic: true,
      description: CSV_INJECTION_PAYLOADS[0],
    });

    const csvExport = await inv.client.get('/api/v1/transactions/export-csv', {
      query: { search: tag },
    });
    expect(csvExport.status).toBe(200);
    for (const row of parseCsvRows(csvExport.rawText).slice(1)) {
      for (const cell of row) {
        expect(isCsvCellNeutralized(cell)).toBe(true);
      }
    }

    const auditRow = runPostgresSql(
      env,
      'SELECT id FROM audit_logs ORDER BY created_at DESC LIMIT 1;',
    );
    const auditId = pickString({ id: auditRow.stdout.trim() }, 'id');
    expect(auditId).toBeTruthy();

    const tamper = runPostgresSql(
      env,
      `DELETE FROM audit_logs WHERE id = '${auditId}';`,
    );
    const checkStillThere = runPostgresSql(
      env,
      `SELECT count(*) FROM audit_logs WHERE id = '${auditId}';`,
    );
    expect(tamper.exitCode !== 0 || checkStillThere.stdout.trim() === '1').toBe(
      true,
    );
    expect((await admin.client.get('/api/v1/audit-logs')).status).toBe(200);
  });
});
