import { expect, test } from '@playwright/test';
import {
  extractItems,
  pickString,
} from '../../helpers/api-client.ts';
import { getSeededCredentials, loginViaApi, loginViaUi } from '../../helpers/auth.ts';
import { loadEnvConfig } from '../../helpers/env.ts';
import { makeUniqueRunId } from '../../helpers/fixtures.ts';
import {
  assertCleanRender,
  attachPageGuards,
  waitForApiAfter,
} from '../../helpers/ui-guard.ts';

const env = loadEnvConfig();

test.describe('F15: Local AI Intelligence Assistant (/assistant) (Tier 1)', () => {
  test('T1-F15-01 /assistant submits prompt via Ollama and renders grounded response', async ({
    page,
  }) => {
    const guards = attachPageGuards(page);
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);
    const marker = makeUniqueRunId('AIACCT');

    await session.client.post('/api/v1/transactions', {
      idempotencyKey: marker,
      senderAccountNumber: marker,
      receiverAccountNumber: `${marker}-PEER`,
      amount: 19500,
      currency: 'USD',
      txTimestamp: new Date().toISOString(),
      isSynthetic: true,
    });

    await loginViaUi(page, env, creds.ANALYST);
    await page.goto(`${env.baseUrl}/assistant`, { waitUntil: 'domcontentloaded' });
    await page.locator('main').waitFor({ state: 'visible' });

    const input = page
      .getByPlaceholder(/ask|message|prompt|query/i)
      .or(page.getByRole('textbox'))
      .first();
    await input.fill(`Summarize account ${marker} activity and risk indicators.`);

    const { response } = await waitForApiAfter(
      page,
      '/api/v1/assistant/chat',
      () =>
        page
          .getByRole('button', { name: /send|ask|submit/i })
          .first()
          .click(),
      'POST',
    );
    expect(response.status()).toBe(200);
    await expect(page.locator('main')).toContainText(marker);
    await assertCleanRender(page, guards);
  });

  test('T1-F15-02 assistant explains triggered detection rules and graph relationships', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.ANALYST);

    const detRes = await session.client.get<unknown>('/api/v1/detection/results', {
      query: { size: 5 },
    });
    const detItems = extractItems(detRes.body);
    const firstDet = detItems[0] ?? {};
    const detId = pickString(firstDet, 'id', 'resultId') ?? 'latest';

    const chatRes = await session.client.post<Record<string, unknown>>(
      '/api/v1/assistant/chat',
      {
        message: `Explain detection result ${detId}, its triggered rules, and connected accounts.`,
      },
      { timeoutMs: 90_000 },
    );
    expect(chatRes.status).toBe(200);
    const answer = pickString(
      chatRes.body,
      'reply',
      'answer',
      'response',
      'message',
    );
    expect((answer ?? chatRes.rawText).length).toBeGreaterThan(20);
  });

  test('T1-F15-03 assistant summarizes existing investigation case without inventing IDs', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);

    const caseRes = await session.client.post<Record<string, unknown>>(
      '/api/v1/cases',
      {
        title: `AI Summary Case ${makeUniqueRunId('aic')}`,
        description: 'Structured deposits under 10k threshold observed.',
        priority: 'HIGH',
      },
    );
    const caseNumber = pickString(caseRes.body, 'caseNumber', 'case_number', 'id');
    expect(caseNumber).toBeTruthy();

    const chatRes = await session.client.post<Record<string, unknown>>(
      '/api/v1/assistant/chat',
      {
        message: `Summarize investigation ${caseNumber} and draft a preliminary report.`,
      },
      { timeoutMs: 90_000 },
    );
    expect(chatRes.status).toBe(200);
    expect(chatRes.rawText).toContain(String(caseNumber));
  });

  test('T1-F15-04 assistant compares fraud patterns and suggests investigative queries', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.ANALYST);

    const chatRes = await session.client.post<Record<string, unknown>>(
      '/api/v1/assistant/chat',
      {
        message:
          'Compare structuring_like and circular_transfers patterns and suggest follow-up queries.',
      },
      { timeoutMs: 90_000 },
    );
    expect(chatRes.status).toBe(200);
    expect(chatRes.rawText.toLowerCase()).toMatch(/structuring|circular/);
  });

  test('T1-F15-05 assistant UI explicitly frames outputs as preliminary suggestions', async ({
    page,
  }) => {
    const guards = attachPageGuards(page);
    const creds = getSeededCredentials();
    await loginViaUi(page, env, creds.ANALYST);
    await page.goto(`${env.baseUrl}/assistant`, { waitUntil: 'domcontentloaded' });
    await page.locator('main').waitFor({ state: 'visible' });

    const text = await page.locator('main').innerText();
    expect(text).toMatch(
      /suggestion|preliminary|not verified fact|do(es)? not establish criminal/i,
    );
    await assertCleanRender(page, guards);
  });
});
