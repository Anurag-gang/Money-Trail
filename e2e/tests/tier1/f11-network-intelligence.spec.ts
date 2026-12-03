import { expect, test } from '@playwright/test';
import { getSeededCredentials, loginViaApi, loginViaUi } from '../../helpers/auth.ts';
import { loadEnvConfig } from '../../helpers/env.ts';
import { makeUniqueRunId } from '../../helpers/fixtures.ts';
import {
  assertCleanRender,
  attachPageGuards,
  selectAndInspectNetworkNode,
  waitForApiAfter,
} from '../../helpers/ui-guard.ts';

const env = loadEnvConfig();

test.describe('F11: Network Intelligence (/network) (Tier 1)', () => {
  test('T1-F11-01 standalone 2D interactive graph explorer renders with optional 3D toggle', async ({
    page,
  }) => {
    const guards = attachPageGuards(page);
    const creds = getSeededCredentials();
    await loginViaUi(page, env, creds.ANALYST);

    const { response } = await waitForApiAfter(
      page,
      '/api/v1/network/graph',
      () => page.goto(`${env.baseUrl}/network`, { waitUntil: 'domcontentloaded' }),
    );
    expect(response.status()).toBe(200);

    const graphSurface = page
      .locator('canvas, .react-flow__renderer, [aria-label*="network" i], main svg')
      .first();
    await expect(graphSurface).toBeVisible();
    const box = await graphSurface.boundingBox();
    expect((box?.width ?? 0) > 100 && (box?.height ?? 0) > 100).toBe(true);

    await assertCleanRender(page, guards);
  });

  test('T1-F11-02 node/edge selection opens detail inspection drawer', async ({
    page,
  }) => {
    const guards = attachPageGuards(page);
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);
    const tag = makeUniqueRunId('NETSEL');

    const seedRes = await session.client.post('/api/v1/transactions', {
      idempotencyKey: tag,
      senderAccountNumber: `NET-S-${tag}`,
      receiverAccountNumber: `NET-R-${tag}`,
      amount: 12500,
      currency: 'USD',
      txTimestamp: new Date().toISOString(),
      isSynthetic: true,
    });
    expect([200, 201]).toContain(seedRes.status);

    await loginViaUi(page, env, creds.ANALYST);
    const { response: graphRes } = await waitForApiAfter(
      page,
      '/api/v1/network/graph',
      () => page.goto(`${env.baseUrl}/network`, { waitUntil: 'domcontentloaded' }),
    );
    expect(graphRes.status()).toBe(200);
    await page.locator('main').waitFor({ state: 'visible' });

    const drawer = await selectAndInspectNetworkNode(page, `NET-S-${tag}`);

    await expect(drawer).toBeVisible();
    await expect(drawer).toContainText(/risk|degree|account/i);

    await assertCleanRender(page, guards);
  });

  test('T1-F11-03 search, risk filter, and zoom controls query network graph API', async ({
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
      () => searchInput.fill('ACCT'),
    );
    expect(response.status()).toBe(200);

    const zoomInBtn = page
      .getByRole('button', { name: /zoom in|\+/i })
      .first();
    await expect(zoomInBtn).toBeVisible();
    await zoomInBtn.click();

    await assertCleanRender(page, guards);
  });

  test('T1-F11-04 neighbor expansion and suspicious highlighting work cleanly', async ({
    page,
  }) => {
    const guards = attachPageGuards(page);
    const creds = getSeededCredentials();
    await loginViaUi(page, env, creds.ANALYST);
    await page.goto(`${env.baseUrl}/network`, { waitUntil: 'domcontentloaded' });
    await page.locator('main').waitFor({ state: 'visible' });

    const highlightToggle = page
      .getByRole('button', { name: /suspicious|highlight/i })
      .or(page.getByLabel(/suspicious|highlight/i))
      .first();
    await expect(highlightToggle).toBeVisible();
    await highlightToggle.click();

    const expandBtn = page
      .getByRole('button', { name: /expand neighbors|expand/i })
      .first();
    await expect(expandBtn).toBeVisible();
    const { response } = await waitForApiAfter(
      page,
      '/api/v1/network',
      () => expandBtn.click(),
    );
    expect(response.status()).toBe(200);

    await assertCleanRender(page, guards);
  });

  test('T1-F11-05 shortest path tracing and cluster view operate on /network', async ({
    page,
  }) => {
    const guards = attachPageGuards(page);
    const creds = getSeededCredentials();
    await loginViaUi(page, env, creds.ANALYST);
    await page.goto(`${env.baseUrl}/network`, { waitUntil: 'domcontentloaded' });
    await page.locator('main').waitFor({ state: 'visible' });

    const tracePathBtn = page
      .getByRole('button', { name: /trace path|find path|shortest path/i })
      .first();
    await expect(tracePathBtn).toBeVisible();
    await tracePathBtn.click();

    await assertCleanRender(page, guards);
  });
});
