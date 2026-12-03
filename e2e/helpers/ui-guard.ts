import { expect, type Locator, type Page, type Response } from '@playwright/test';

export interface PageGuardReport {
  consoleErrors: string[];
  pageErrors: string[];
  serverErrors: string[];
}

export interface PageGuardOptions {
  allowConsoleErrorPatterns?: RegExp[];
  allowStatusCodesAbove500?: boolean;
}

const PLACEHOLDER_REGEX =
  /\b(TODO|FIXME|Lorem ipsum|Coming Soon|Mock Data)\b/i;

const ISOLATED_TOKEN_REGEX =
  /(^|[\s:>=([{"'$/+-])(undefined|NaN)([\s<,.;)%\]}"'!/]|$)/;

const CRIMINAL_ACCUSATION_REGEX =
  /\b(guilty of|committed fraud|criminal conduct proven|convicted of laundering)\b/gi;

const NEGATION_PREFIX_REGEX =
  /\b(not|never|no|neither|nor|cannot|can't|don't|doesn't|didn't|isn't|aren't|won't|without)\b/i;

export function findForbiddenUiText(text: string): string[] {
  const violations: string[] = [];

  const placeholderMatch = PLACEHOLDER_REGEX.exec(text);
  if (placeholderMatch) {
    violations.push(`Forbidden placeholder text detected: "${placeholderMatch[0]}"`);
  }

  const tokenMatch = ISOLATED_TOKEN_REGEX.exec(text);
  if (tokenMatch) {
    violations.push(`Forbidden JS artifact token detected: "${tokenMatch[2]}"`);
  }

  for (const match of text.matchAll(CRIMINAL_ACCUSATION_REGEX)) {
    const idx = match.index ?? 0;
    const windowStart = Math.max(0, idx - 80);
    const before = text.slice(windowStart, idx);
    const lastBoundary = Math.max(
      before.lastIndexOf('.'),
      before.lastIndexOf('!'),
      before.lastIndexOf('?'),
      before.lastIndexOf('\n'),
      before.lastIndexOf(';'),
      before.lastIndexOf(':'),
      before.lastIndexOf(','),
    );
    const clausePrefix =
      lastBoundary >= 0 ? before.slice(lastBoundary + 1) : before;
    if (!NEGATION_PREFIX_REGEX.test(clausePrefix)) {
      violations.push(
        `Forbidden criminal-conduct claim detected: "${match[0]}"`,
      );
      break;
    }
  }

  return violations;
}

export function attachPageGuards(
  page: Page,
  options?: PageGuardOptions,
): PageGuardReport {
  const report: PageGuardReport = {
    consoleErrors: [],
    pageErrors: [],
    serverErrors: [],
  };

  page.on('console', (msg) => {
    if (msg.type() !== 'error') {
      return;
    }
    const text = msg.text();
    const allowed = options?.allowConsoleErrorPatterns?.some((re) =>
      re.test(text),
    );
    if (!allowed) {
      report.consoleErrors.push(text);
    }
  });

  page.on('pageerror', (err) => {
    report.pageErrors.push(err.message);
  });

  page.on('response', (res) => {
    if (res.status() >= 500 && !options?.allowStatusCodesAbove500) {
      report.serverErrors.push(`${res.status()} ${res.url()}`);
    }
  });

  return report;
}

export async function assertNoHorizontalOverflow(page: Page): Promise<void> {
  const dimensions = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    dimensions.scrollWidth,
    `Horizontal overflow detected: scrollWidth=${dimensions.scrollWidth}, innerWidth=${dimensions.innerWidth}`,
  ).toBeLessThanOrEqual(dimensions.innerWidth + 1);
}

export async function assertCleanRender(
  page: Page,
  guards: PageGuardReport,
  options?: { checkOverflow?: boolean; allowMissingMain?: boolean },
): Promise<void> {
  expect(guards.pageErrors, 'Uncaught pageerror events').toEqual([]);
  expect(guards.consoleErrors, 'Console error messages').toEqual([]);
  expect(guards.serverErrors, 'HTTP 5xx responses').toEqual([]);

  const bodyText = (await page.locator('body').innerText()).trim();
  expect(bodyText.length, 'Rendered page body must not be empty').toBeGreaterThan(
    0,
  );

  const mainCount = await page.locator('main').count();
  if (!options?.allowMissingMain) {
    expect(
      mainCount,
      'Expected <main> landmark on page (pass allowMissingMain: true for non-shell routes)',
    ).toBeGreaterThan(0);
  }
  if (mainCount > 0) {
    const mainText = (await page.locator('main').first().innerText()).trim();
    expect(mainText.length, 'Main landmark must not be empty').toBeGreaterThan(0);
  }

  const forbidden = findForbiddenUiText(bodyText);
  expect(forbidden, 'Forbidden placeholder/artifact/criminal-claim text').toEqual(
    [],
  );

  if (options?.checkOverflow !== false) {
    await assertNoHorizontalOverflow(page);
  }
}

export async function gotoAndReady(page: Page, url: string): Promise<void> {
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.locator('body').waitFor({ state: 'visible' });
}

export async function waitForApiAfter<T>(
  page: Page,
  urlFragment: string | RegExp,
  action: () => Promise<T>,
  method?: string,
): Promise<{ result: T; response: Response }> {
  const responsePromise = page.waitForResponse((res) => {
    const urlMatch =
      typeof urlFragment === 'string'
        ? res.url().includes(urlFragment)
        : urlFragment.test(res.url());
    const methodMatch = method
      ? res.request().method().toUpperCase() === method.toUpperCase()
      : true;
    return urlMatch && methodMatch;
  });

  const result = await action();
  const response = await responsePromise;
  return { result, response };
}

export async function selectAndInspectNetworkNode(
  page: Page,
  accountSearchQuery: string,
): Promise<Locator> {
  const drawer = page
    .getByRole('dialog')
    .or(page.locator('[role="complementary"], aside'))
    .first();

  const domNode = page
    .locator(
      '.react-flow__node, [data-node-id], button[aria-label*="account" i], [role="listitem"] button',
    )
    .first();

  if ((await domNode.count()) > 0 && (await domNode.isVisible())) {
    await domNode.click();
    return drawer;
  }

  const searchInput = page
    .getByPlaceholder(/search|account/i)
    .or(page.getByLabel(/search|account/i))
    .first();
  if ((await searchInput.count()) > 0 && (await searchInput.isVisible())) {
    await waitForApiAfter(page, '/api/v1/network/graph', () =>
      searchInput.fill(accountSearchQuery),
    );
  }

  if ((await domNode.count()) > 0 && (await domNode.isVisible())) {
    await domNode.click();
    return drawer;
  }

  const canvas = page.locator('main canvas').first();
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  expect(box).not.toBeNull();
  if (box) {
    const offsets: Array<[number, number]> = [
      [0.5, 0.5],
      [0.35, 0.5],
      [0.65, 0.5],
      [0.5, 0.35],
      [0.5, 0.65],
      [0.4, 0.4],
      [0.6, 0.6],
    ];
    for (const [rx, ry] of offsets) {
      await page.mouse.click(box.x + box.width * rx, box.y + box.height * ry);
      if ((await drawer.count()) > 0 && (await drawer.isVisible())) {
        break;
      }
    }
  }

  return drawer;
}
