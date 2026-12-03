import { expect, test } from '@playwright/test';
import { getSeededCredentials, loginViaUi } from '../../helpers/auth.ts';
import { loadEnvConfig } from '../../helpers/env.ts';
import {
  assertCleanRender,
  attachPageGuards,
  waitForApiAfter,
} from '../../helpers/ui-guard.ts';

const env = loadEnvConfig();

test.describe('F09: Command Center (/dashboard) Edge Cases (Tier 2)', () => {
  test('T2-F09-01 WebGL-disabled 3D fallback renders cleanly on /dashboard @no-webgl', async ({
    page,
  }) => {
    const guards = attachPageGuards(page, {
      allowConsoleErrorPatterns: [/WebGL/i],
    });
    const creds = getSeededCredentials();
    await loginViaUi(page, env, creds.ANALYST);
    await page.goto(`${env.baseUrl}/dashboard`, { waitUntil: 'domcontentloaded' });
    await page.locator('main').waitFor({ state: 'visible' });

    await expect(page.locator('main')).toContainText(/transaction|risk|alert/i);
    await assertCleanRender(page, guards);
  });

  test('T2-F09-02 empty future date-range renders zeroed KPIs without NaN or undefined', async ({
    page,
  }) => {
    const guards = attachPageGuards(page);
    const creds = getSeededCredentials();
    await loginViaUi(page, env, creds.ANALYST);
    await page.goto(`${env.baseUrl}/dashboard?from=2099-01-01&to=2099-01-02`, {
      waitUntil: 'domcontentloaded',
    });
    await page.locator('main').waitFor({ state: 'visible' });
    await assertCleanRender(page, guards);
  });

  test('T2-F09-03 unauthenticated /dashboard redirects to /login without leaking KPIs', async ({
    page,
  }) => {
    const guards = attachPageGuards(page, {
      allowConsoleErrorPatterns: [/401/],
    });
    await page.goto(`${env.baseUrl}/dashboard`, { waitUntil: 'domcontentloaded' });
    await expect(page).toHaveURL(/\/login/);
    await assertCleanRender(page, guards, { allowMissingMain: true });
  });

  test('T2-F09-04 summary transport failure displays visible error state while shell stays interactive and recovers', async ({
    page,
  }) => {
    const guards = attachPageGuards(page, {
      allowConsoleErrorPatterns: [
        /net::ERR_FAILED|Failed to fetch|NetworkError/i,
      ],
    });
    const creds = getSeededCredentials();
    await loginViaUi(page, env, creds.ANALYST);

    let allowSummary = false;
    await page.route('**/api/v1/dashboard/summary*', (route) =>
      allowSummary ? route.continue() : route.abort('failed'),
    );

    await page.goto(`${env.baseUrl}/dashboard`, { waitUntil: 'domcontentloaded' });
    await page.locator('main').waitFor({ state: 'visible' });
    await expect(page.locator('main')).toContainText(
      /error|unavailable|retry|failed|degraded|could not/i,
      { timeout: 15_000 },
    );
    await expect(page.getByRole('link').first()).toBeVisible();
    expect(guards.pageErrors).toEqual([]);

    allowSummary = true;
    const retryBtn = page
      .getByRole('button', { name: /retry|try again|refresh|reload/i })
      .first();
    const { response: recoveryRes } = await waitForApiAfter(
      page,
      '/api/v1/dashboard/summary',
      async () => {
        if ((await retryBtn.count()) > 0 && (await retryBtn.isVisible())) {
          await retryBtn.click();
        } else {
          await page.reload({ waitUntil: 'domcontentloaded' });
        }
      },
    );
    expect(recoveryRes.status()).toBe(200);
    await expect(page.locator('main')).toContainText(/transaction|risk|alert/i);
    await assertCleanRender(page, guards);
  });

  test('T2-F09-05 mobile viewport 375x812 renders /dashboard with zero horizontal overflow @responsive', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    const guards = attachPageGuards(page);
    const creds = getSeededCredentials();
    await loginViaUi(page, env, creds.ANALYST);
    await page.goto(`${env.baseUrl}/dashboard`, { waitUntil: 'domcontentloaded' });
    await page.locator('main').waitFor({ state: 'visible' });

    await assertCleanRender(page, guards, { checkOverflow: true });
  });
});
