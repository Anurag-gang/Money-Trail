import { expect, test } from '@playwright/test';
import { isRecord } from '../../helpers/api-client.ts';
import { getSeededCredentials, loginViaApi, loginViaUi } from '../../helpers/auth.ts';
import { loadEnvConfig } from '../../helpers/env.ts';
import { makeUniqueRunId } from '../../helpers/fixtures.ts';
import {
  assertCleanRender,
  attachPageGuards,
  waitForApiAfter,
} from '../../helpers/ui-guard.ts';

const env = loadEnvConfig();

test.describe('F09: Command Center (/dashboard) (Tier 1)', () => {
  test('T1-F09-01 live KPI cards load from /api/v1/dashboard/summary', async ({
    page,
  }) => {
    const guards = attachPageGuards(page);
    const creds = getSeededCredentials();
    await loginViaUi(page, env, creds.ANALYST);

    const { response } = await waitForApiAfter(
      page,
      '/api/v1/dashboard/summary',
      () => page.goto(`${env.baseUrl}/dashboard`, { waitUntil: 'domcontentloaded' }),
    );
    expect(response.status()).toBe(200);
    const payload = await response.json();
    expect(isRecord(payload)).toBe(true);

    const mainText = await page.locator('main').innerText();
    expect(mainText).toMatch(/transaction|flagged|risk|investigation|volume/i);
    await assertCleanRender(page, guards);
  });

  test('T1-F09-02 date-range filter re-queries /api/v1/dashboard/summary', async ({
    page,
  }) => {
    const guards = attachPageGuards(page);
    const creds = getSeededCredentials();
    await loginViaUi(page, env, creds.ANALYST);
    await page.goto(`${env.baseUrl}/dashboard`, { waitUntil: 'domcontentloaded' });
    await page.locator('main').waitFor({ state: 'visible' });

    const rangeControl = page
      .getByRole('combobox', { name: /range|window|period|date/i })
      .or(page.getByRole('button', { name: /7d|24h|30d|date/i }))
      .first();

    const { response } = await waitForApiAfter(
      page,
      '/api/v1/dashboard/summary',
      () => rangeControl.click(),
    );
    expect(response.status()).toBe(200);
    await assertCleanRender(page, guards);
  });

  test('T1-F09-03 Recharts visualizations render non-zero SVG charts', async ({
    page,
  }) => {
    const guards = attachPageGuards(page);
    const creds = getSeededCredentials();
    await loginViaUi(page, env, creds.ANALYST);
    await page.goto(`${env.baseUrl}/dashboard`, { waitUntil: 'domcontentloaded' });
    await page.locator('main').waitFor({ state: 'visible' });

    const charts = page.locator('svg.recharts-surface, main svg');
    await expect(charts.first()).toBeVisible();
    const box = await charts.first().boundingBox();
    expect(box).not.toBeNull();
    expect((box?.width ?? 0) > 50 && (box?.height ?? 0) > 50).toBe(true);

    await assertCleanRender(page, guards);
  });

  test('T1-F09-04 recent alerts, network activity, and system health panels render', async ({
    page,
  }) => {
    const guards = attachPageGuards(page);
    const creds = getSeededCredentials();
    await loginViaUi(page, env, creds.ANALYST);
    await page.goto(`${env.baseUrl}/dashboard`, { waitUntil: 'domcontentloaded' });
    await page.locator('main').waitFor({ state: 'visible' });

    const mainText = await page.locator('main').innerText();
    expect(mainText).toMatch(/recent alerts|alerts/i);
    expect(mainText).toMatch(/network|activity/i);
    expect(mainText).toMatch(/health|status|online|up/i);

    await assertCleanRender(page, guards);
  });

  test('T1-F09-05 lazy-loaded 3D network canvas or fallback renders and SSE pushes live update', async ({
    page,
  }) => {
    const guards = attachPageGuards(page);
    const creds = getSeededCredentials();
    await loginViaUi(page, env, creds.INVESTIGATOR);
    await page.goto(`${env.baseUrl}/dashboard`, { waitUntil: 'domcontentloaded' });
    await page.locator('main').waitFor({ state: 'visible' });

    const hasVisual =
      (await page.locator('canvas').count()) > 0 ||
      (await page.locator('main svg').count()) > 0;
    expect(hasVisual).toBe(true);

    const { session } = await loginViaApi(env, creds.INVESTIGATOR);
    const marker = makeUniqueRunId('dash-live');
    const before = await page.locator('main').innerText();
    await session.client.post('/api/v1/transactions', {
      idempotencyKey: marker,
      senderAccountNumber: `DASH-S-${marker}`,
      receiverAccountNumber: `DASH-R-${marker}`,
      amount: 88000,
      currency: 'USD',
      txTimestamp: new Date().toISOString(),
      isSynthetic: true,
    });

    await expect
      .poll(async () => (await page.locator('main').innerText()) !== before, {
        timeout: 15_000,
      })
      .toBe(true);

    await assertCleanRender(page, guards);
  });
});
