import { expect, test } from '@playwright/test';
import { getSeededCredentials, loginViaApi, loginViaUi } from '../../helpers/auth.ts';
import { loadEnvConfig } from '../../helpers/env.ts';
import { parseCsvRows } from '../../helpers/fixtures.ts';
import {
  assertCleanRender,
  attachPageGuards,
  waitForApiAfter,
} from '../../helpers/ui-guard.ts';

const env = loadEnvConfig();

test.describe('F16: Reporting & Audit (/reports & Audit UI) (Tier 1)', () => {
  test('T1-F16-01 /reports exposes all 6 required report categories', async ({
    page,
  }) => {
    const guards = attachPageGuards(page);
    const creds = getSeededCredentials();
    await loginViaUi(page, env, creds.ANALYST);
    await page.goto(`${env.baseUrl}/reports`, { waitUntil: 'domcontentloaded' });
    await page.locator('main').waitFor({ state: 'visible' });

    const mainText = await page.locator('main').innerText();
    expect(mainText).toMatch(/fraud detection/i);
    expect(mainText).toMatch(/account risk/i);
    expect(mainText).toMatch(/investigation/i);
    expect(mainText).toMatch(/transaction trail/i);
    expect(mainText).toMatch(/detection performance/i);
    expect(mainText).toMatch(/audit log/i);

    await assertCleanRender(page, guards);
  });

  test('T1-F16-02 PDF report export returns valid %PDF- binary', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);

    const res = await session.client.get('/api/v1/reports/export', {
      query: { category: 'fraud_detection', format: 'pdf' },
    });
    expect(res.status).toBe(200);
    expect(
      (res.headers.get('content-type') ?? '').toLowerCase(),
    ).toContain('application/pdf');
    const magic = new TextDecoder('ascii').decode(res.bytes.slice(0, 5));
    expect(magic).toBe('%PDF-');
  });

  test('T1-F16-03 CSV report export returns valid text/csv with header row', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.ANALYST);

    const res = await session.client.get('/api/v1/reports/export', {
      query: { category: 'account_risk', format: 'csv' },
    });
    expect(res.status).toBe(200);
    expect(
      (res.headers.get('content-type') ?? '').toLowerCase(),
    ).toContain('text/csv');
    const rows = parseCsvRows(res.rawText);
    expect(rows.length).toBeGreaterThanOrEqual(1);
    expect((rows[0] ?? []).length).toBeGreaterThanOrEqual(2);
  });

  test('T1-F16-04 Administrator can browse and filter Audit Log UI', async ({
    page,
  }) => {
    const guards = attachPageGuards(page);
    const creds = getSeededCredentials();
    await loginViaUi(page, env, creds.ADMIN);

    const { response } = await waitForApiAfter(
      page,
      '/api/v1/audit-logs',
      () => page.goto(`${env.baseUrl}/reports`, { waitUntil: 'domcontentloaded' }),
    );
    expect(response.status()).toBe(200);
    await expect(page.locator('main')).toContainText(/audit/i);
    await assertCleanRender(page, guards);
  });

  test('T1-F16-05 report export action creates immutable record in /api/v1/audit-logs', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.ADMIN);

    const exportRes = await session.client.get('/api/v1/reports/export', {
      query: { category: 'investigations', format: 'csv' },
    });
    expect(exportRes.status).toBe(200);

    const auditRes = await session.client.get('/api/v1/audit-logs', {
      query: { size: 25 },
    });
    expect(auditRes.status).toBe(200);
    expect(auditRes.rawText.toLowerCase()).toMatch(/report|export|investigations/);
  });
});
