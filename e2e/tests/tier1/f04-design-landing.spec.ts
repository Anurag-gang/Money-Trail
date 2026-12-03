import { expect, test } from '@playwright/test';
import { ApiClient, isRecord } from '../../helpers/api-client.ts';
import { loadEnvConfig } from '../../helpers/env.ts';
import {
  assertCleanRender,
  attachPageGuards,
  gotoAndReady,
  waitForApiAfter,
} from '../../helpers/ui-guard.ts';

const env = loadEnvConfig();

function extractFiniteMetricValues(payload: unknown): number[] {
  if (!isRecord(payload)) {
    return [];
  }
  const source = isRecord(payload['data']) ? payload['data'] : payload;
  return Object.values(source).filter(
    (v): v is number =>
      typeof v === 'number' &&
      Number.isFinite(v) &&
      v >= 0 &&
      v < 1_000_000_000,
  );
}

test.describe('F04: Frontend Design System & Public Landing Page (Tier 1)', () => {
  test('T1-F04-01 landing page renders required structural sections cleanly @responsive', async ({
    page,
  }) => {
    const guards = attachPageGuards(page);
    await gotoAndReady(page, `${env.baseUrl}/`);

    const bodyText = await page.locator('body').innerText();
    expect(bodyText).toMatch(/MONEY TRAIL/i);
    expect(bodyText).toMatch(/Every Transaction Leaves a Trail/i);
    expect(bodyText).toMatch(/How It Works|Detection|Network|Follow the Money/i);
    expect(await page.locator('footer').count()).toBeGreaterThanOrEqual(1);

    await assertCleanRender(page, guards, { allowMissingMain: true });
  });

  test('T1-F04-02 design system applies #F1F2F4 light-grey foundation and Geist typography', async ({
    page,
  }) => {
    const guards = attachPageGuards(page);
    await gotoAndReady(page, `${env.baseUrl}/`);

    const styles = await page.evaluate(async () => {
      await document.fonts.ready;
      const bodyStyle = window.getComputedStyle(document.body);
      const htmlStyle = window.getComputedStyle(document.documentElement);
      const loadedFonts: string[] = [];
      document.fonts.forEach((fontFace) => {
        loadedFonts.push(fontFace.family);
      });
      return {
        bodyBg: bodyStyle.backgroundColor,
        htmlBg: htmlStyle.backgroundColor,
        fontFamily: bodyStyle.fontFamily,
        loadedFonts,
      };
    });

    const hasLightGreyFoundation =
      styles.bodyBg === 'rgb(241, 242, 244)' ||
      styles.htmlBg === 'rgb(241, 242, 244)';
    expect(
      hasLightGreyFoundation,
      `Expected #F1F2F4 rgb(241, 242, 244), got body=${styles.bodyBg} html=${styles.htmlBg}`,
    ).toBe(true);
    expect(
      `${styles.fontFamily} ${styles.loadedFonts.join(' ')}`.toLowerCase(),
    ).toContain('geist');

    await assertCleanRender(page, guards, { allowMissingMain: true });
  });

  test('T1-F04-03 landing page public metrics match live backend /api/v1/public/demo-metrics', async ({
    page,
  }) => {
    const guards = attachPageGuards(page);
    const apiClient = new ApiClient(env.apiUrl);
    const apiRes = await apiClient.get<Record<string, unknown>>(
      '/api/v1/public/demo-metrics',
    );
    expect(apiRes.status).toBe(200);
    expect(isRecord(apiRes.body)).toBe(true);

    const metricsPromise = page.waitForResponse(
      (r) => r.url().includes('/api/v1/public/demo-metrics') && r.ok(),
    );
    await page.goto(`${env.baseUrl}/`, { waitUntil: 'domcontentloaded' });
    const uiMetricsRes = await metricsPromise;
    expect(uiMetricsRes.status()).toBe(200);

    const uiMetricsJson: unknown = await uiMetricsRes.json();
    expect(isRecord(uiMetricsJson)).toBe(true);
    const metricValues = extractFiniteMetricValues(uiMetricsJson);
    expect(metricValues.length).toBeGreaterThanOrEqual(1);

    await expect
      .poll(
        async () => {
          const normalizedBody = (
            await page.locator('body').innerText()
          ).replace(/,/g, '');
          return metricValues.filter((val) =>
            normalizedBody.includes(String(val)),
          ).length;
        },
        { timeout: 10_000 },
      )
      .toBeGreaterThanOrEqual(1);

    await assertCleanRender(page, guards, { allowMissingMain: true });
  });

  test('T1-F04-04 interactive fund tracing demo on landing page fetches /api/v1/public/demo-trace', async ({
    page,
  }) => {
    const guards = attachPageGuards(page);
    await gotoAndReady(page, `${env.baseUrl}/`);

    const traceBtn = page
      .getByRole('button', { name: /trace|run demo|simulate trace|follow/i })
      .first();

    const { response } = await waitForApiAfter(
      page,
      '/api/v1/public/demo-trace',
      () => traceBtn.click(),
    );
    expect(response.status()).toBe(200);
    const payload = await response.json();
    expect(isRecord(payload)).toBe(true);

    await assertCleanRender(page, guards, { allowMissingMain: true });
  });

  test('T1-F04-05 synthetic and non-criminal-conduct disclaimer banner is visible', async ({
    page,
  }) => {
    const guards = attachPageGuards(page);
    await gotoAndReady(page, `${env.baseUrl}/`);

    const fullText = await page.locator('body').innerText();
    expect(fullText).toMatch(/synthetic/i);
    expect(fullText).toMatch(
      /do(es)? not establish (actual )?criminal conduct|not.*evidence of.*crime|demonstration/i,
    );

    await assertCleanRender(page, guards, { allowMissingMain: true });
  });
});
