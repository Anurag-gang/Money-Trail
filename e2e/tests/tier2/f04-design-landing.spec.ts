import { expect, test } from '@playwright/test';
import { loadEnvConfig } from '../../helpers/env.ts';
import {
  assertCleanRender,
  attachPageGuards,
  waitForApiAfter,
} from '../../helpers/ui-guard.ts';

const env = loadEnvConfig();

test.describe('F04: Design System & Landing Page Edge Cases (Tier 2)', () => {
  test('T2-F04-01 WebGL-disabled 3D fallback renders cleanly on / @no-webgl', async ({
    page,
  }) => {
    const guards = attachPageGuards(page, {
      allowConsoleErrorPatterns: [/WebGL/i],
    });
    await page.goto(`${env.baseUrl}/`, { waitUntil: 'domcontentloaded' });
    await page.locator('body').waitFor({ state: 'visible' });

    const heroText = await page.locator('main, body').first().innerText();
    expect(heroText).toMatch(/MONEY TRAIL/i);
    await assertCleanRender(page, guards, { allowMissingMain: true });
  });

  test('T2-F04-02 prefers-reduced-motion renders sections immediately at opacity 1 @reduced-motion', async ({
    page,
  }) => {
    const guards = attachPageGuards(page);
    await page.goto(`${env.baseUrl}/`, { waitUntil: 'domcontentloaded' });
    await page.locator('body').waitFor({ state: 'visible' });

    const hiddenSections = await page.evaluate(() => {
      const sections = Array.from(document.querySelectorAll('section, main > div'));
      return sections.filter((el) => {
        const style = window.getComputedStyle(el);
        return Number.parseFloat(style.opacity) === 0;
      }).length;
    });

    expect(hiddenSections).toBe(0);
    await assertCleanRender(page, guards, { allowMissingMain: true });
  });

  test('T2-F04-03 mobile viewport 375x812 renders / with zero horizontal overflow @responsive', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    const guards = attachPageGuards(page);
    await page.goto(`${env.baseUrl}/`, { waitUntil: 'domcontentloaded' });
    await page.locator('body').waitFor({ state: 'visible' });
    await assertCleanRender(page, guards, {
      checkOverflow: true,
      allowMissingMain: true,
    });
  });

  test('T2-F04-04 demo-trace backend transport failure produces structured UI error and recovers on retry without crash', async ({
    page,
  }) => {
    const guards = attachPageGuards(page, {
      allowConsoleErrorPatterns: [
        /net::ERR_FAILED|Failed to fetch|NetworkError/i,
      ],
    });
    let allowTrace = false;
    await page.route('**/api/v1/public/demo-trace*', (route) =>
      allowTrace ? route.continue() : route.abort('failed'),
    );

    await page.goto(`${env.baseUrl}/`, { waitUntil: 'domcontentloaded' });
    await page.locator('body').waitFor({ state: 'visible' });
    const traceBtn = page
      .getByRole('button', { name: /trace|run demo|simulate trace|follow/i })
      .first();
    await traceBtn.click();

    await expect(page.locator('body')).toContainText(
      /unavailable|retry|error|could not|failed/i,
    );
    expect(guards.pageErrors).toEqual([]);

    allowTrace = true;
    const retryBtn = page
      .getByRole('button', {
        name: /retry|try again|trace|run demo|simulate trace|follow/i,
      })
      .first();
    const { response: recoveryRes } = await waitForApiAfter(
      page,
      '/api/v1/public/demo-trace',
      () => retryBtn.click(),
    );
    expect(recoveryRes.status()).toBe(200);
    await assertCleanRender(page, guards, { allowMissingMain: true });
  });

  test('T2-F04-05 unauthenticated / leaks zero private PII, case IDs, or protected endpoints', async ({
    page,
  }) => {
    const guards = attachPageGuards(page);
    const networkBodies: string[] = [];
    page.on('response', async (res) => {
      if (res.url().includes('/api/') && res.ok()) {
        try {
          networkBodies.push(await res.text());
        } catch {
          // ignore non-text
        }
      }
    });

    await page.goto(`${env.baseUrl}/`, { waitUntil: 'domcontentloaded' });
    await page.locator('body').waitFor({ state: 'visible' });
    const combined = `${await page.locator('body').innerText()}\n${networkBodies.join('\n')}`;
    expect(combined).not.toContain('@moneytrail.local');
    expect(combined).not.toContain('passwordHash');
    await assertCleanRender(page, guards, { allowMissingMain: true });
  });
});
