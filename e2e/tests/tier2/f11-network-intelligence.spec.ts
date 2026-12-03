import { expect, test } from '@playwright/test';
import { getSeededCredentials, loginViaApi, loginViaUi } from '../../helpers/auth.ts';
import { loadEnvConfig } from '../../helpers/env.ts';
import { makeUniqueRunId } from '../../helpers/fixtures.ts';
import {
  assertCleanRender,
  attachPageGuards,
  waitForApiAfter,
} from '../../helpers/ui-guard.ts';

const env = loadEnvConfig();

test.describe('F11: Network Intelligence (/network) Edge Cases (Tier 2)', () => {
  test('T2-F11-01 2D interactive graph remains 100% functional with WebGL disabled @no-webgl', async ({
    page,
  }) => {
    const guards = attachPageGuards(page, {
      allowConsoleErrorPatterns: [/WebGL/i],
    });
    const creds = getSeededCredentials();
    await loginViaUi(page, env, creds.ANALYST);
    await page.goto(`${env.baseUrl}/network`, { waitUntil: 'domcontentloaded' });
    await page.locator('main').waitFor({ state: 'visible' });

    const graphSurface = page
      .locator('canvas, .react-flow__renderer, [aria-label*="network" i], main svg')
      .first();
    await expect(graphSurface).toBeVisible();
    await assertCleanRender(page, guards);
  });

  test('T2-F11-02 zero-result risk filter displays empty graph state cleanly', async ({
    page,
  }) => {
    const guards = attachPageGuards(page);
    const creds = getSeededCredentials();
    await loginViaUi(page, env, creds.ANALYST);
    await page.goto(`${env.baseUrl}/network`, { waitUntil: 'domcontentloaded' });
    await page.locator('main').waitFor({ state: 'visible' });

    const searchInput = page
      .getByPlaceholder(/search|account/i)
      .or(page.getByLabel(/search|account/i))
      .first();
    const { response } = await waitForApiAfter(
      page,
      '/api/v1/network/graph',
      () => searchInput.fill('NONEXISTENT-GRAPH-NODE-99999'),
    );
    expect(response.status()).toBeLessThan(500);
    await expect(page.locator('main')).toContainText(/no matching|no nodes|empty/i);
    await assertCleanRender(page, guards);
  });

  test('T2-F11-03 unreachable path query between disconnected accounts displays no-path message', async ({
    page,
  }) => {
    const guards = attachPageGuards(page);
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);
    const tag = makeUniqueRunId('ISOL');

    await session.client.post('/api/v1/transactions', {
      idempotencyKey: `${tag}-1`,
      senderAccountNumber: `${tag}-A`,
      receiverAccountNumber: `${tag}-B`,
      amount: 300,
      currency: 'USD',
      txTimestamp: new Date().toISOString(),
      isSynthetic: true,
    });
    await session.client.post('/api/v1/transactions', {
      idempotencyKey: `${tag}-2`,
      senderAccountNumber: `${tag}-C`,
      receiverAccountNumber: `${tag}-D`,
      amount: 300,
      currency: 'USD',
      txTimestamp: new Date().toISOString(),
      isSynthetic: true,
    });

    await loginViaUi(page, env, creds.ANALYST);
    await page.goto(`${env.baseUrl}/network`, { waitUntil: 'domcontentloaded' });
    await page.locator('main').waitFor({ state: 'visible' });

    const srcInput = page.getByLabel(/source/i).first();
    const dstInput = page.getByLabel(/target|destination/i).first();
    await srcInput.fill(`${tag}-A`);
    await dstInput.fill(`${tag}-D`);
    await page
      .getByRole('button', { name: /trace path|find path|shortest path/i })
      .first()
      .click();

    await expect(page.locator('main')).toContainText(/no path|unreachable|not connected/i);
    await assertCleanRender(page, guards);
  });

  test('T2-F11-04 neighbor expansion on leaf node keeps graph intact without crash', async ({
    page,
  }) => {
    const guards = attachPageGuards(page);
    const creds = getSeededCredentials();
    await loginViaUi(page, env, creds.ANALYST);
    await page.goto(`${env.baseUrl}/network`, { waitUntil: 'domcontentloaded' });
    await page.locator('main').waitFor({ state: 'visible' });

    const expandBtn = page
      .getByRole('button', { name: /expand neighbors|expand/i })
      .first();
    await expect(expandBtn).toBeVisible();
    await expandBtn.click();
    await assertCleanRender(page, guards);
  });

  test('T2-F11-05 mobile viewport 375x812 renders /network with zero horizontal overflow @responsive', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    const guards = attachPageGuards(page);
    const creds = getSeededCredentials();
    await loginViaUi(page, env, creds.ANALYST);
    await page.goto(`${env.baseUrl}/network`, { waitUntil: 'domcontentloaded' });
    await page.locator('main').waitFor({ state: 'visible' });

    await assertCleanRender(page, guards, { checkOverflow: true });
  });
});
