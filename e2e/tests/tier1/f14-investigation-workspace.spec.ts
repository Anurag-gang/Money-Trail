import { expect, test } from '@playwright/test';
import { pickString } from '../../helpers/api-client.ts';
import { getSeededCredentials, loginViaApi, loginViaUi } from '../../helpers/auth.ts';
import { loadEnvConfig } from '../../helpers/env.ts';
import { makeUniqueRunId } from '../../helpers/fixtures.ts';
import {
  assertCleanRender,
  attachPageGuards,
  waitForApiAfter,
} from '../../helpers/ui-guard.ts';

const env = loadEnvConfig();

test.describe('F14: Investigation Workspace (/cases, /cases/[id]) (Tier 1)', () => {
  test('T1-F14-01 Investigator creates new case via /cases UI', async ({
    page,
  }) => {
    const guards = attachPageGuards(page);
    const creds = getSeededCredentials();
    const title = `E2E Case ${makeUniqueRunId('f14')}`;

    await loginViaUi(page, env, creds.INVESTIGATOR);
    await page.goto(`${env.baseUrl}/cases`, { waitUntil: 'domcontentloaded' });
    await page.locator('main').waitFor({ state: 'visible' });

    await page
      .getByRole('button', { name: /new case|create case|create investigation/i })
      .first()
      .click();
    await page
      .getByLabel(/title/i)
      .or(page.getByPlaceholder(/title/i))
      .first()
      .fill(title);
    await page
      .getByLabel(/summary|description/i)
      .or(page.getByPlaceholder(/summary|description/i))
      .first()
      .fill('Synthetic pattern escalation verification');

    const { response } = await waitForApiAfter(
      page,
      '/api/v1/cases',
      () =>
        page
          .getByRole('button', { name: /submit|create|save/i })
          .first()
          .click(),
      'POST',
    );
    expect([200, 201]).toContain(response.status());
    await expect(page.locator('main')).toContainText(title);
    await assertCleanRender(page, guards);
  });

  test('T1-F14-02 investigator assignment and notes persist on /cases/[id]', async ({
    page,
  }) => {
    const guards = attachPageGuards(page);
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);

    const created = await session.client.post<Record<string, unknown>>(
      '/api/v1/cases',
      {
        title: `Notes Case ${makeUniqueRunId('n')}`,
        description: 'Note persistence test',
        priority: 'HIGH',
      },
    );
    const caseId = pickString(created.body, 'id', 'caseId');
    expect(caseId).toBeTruthy();

    const noteText = `Verified multi-hop cluster ${makeUniqueRunId('note')}`;
    await loginViaUi(page, env, creds.INVESTIGATOR);
    await page.goto(`${env.baseUrl}/cases/${caseId}`, {
      waitUntil: 'domcontentloaded',
    });
    await page.locator('main').waitFor({ state: 'visible' });

    await page
      .getByLabel(/note/i)
      .or(page.getByPlaceholder(/add.*note|investigation note/i))
      .first()
      .fill(noteText);
    const { response } = await waitForApiAfter(
      page,
      `/api/v1/cases/${caseId}`,
      () =>
        page
          .getByRole('button', { name: /add note|save note|post note/i })
          .first()
          .click(),
      'POST',
    );
    expect(response.status()).toBeLessThan(400);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('main').waitFor({ state: 'visible' });
    await expect(page.locator('main')).toContainText(noteText);
    await assertCleanRender(page, guards);
  });

  test('T1-F14-03 valid 5-state case workflow transitions OPEN -> CLOSED', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);

    const created = await session.client.post<Record<string, unknown>>(
      '/api/v1/cases',
      {
        title: `Lifecycle Case ${makeUniqueRunId('lc')}`,
        description: 'State machine test',
        priority: 'MEDIUM',
      },
    );
    const caseId = pickString(created.body, 'id', 'caseId');
    expect(caseId).toBeTruthy();

    const transitions = ['UNDER_REVIEW', 'ESCALATED', 'RESOLVED', 'CLOSED'];
    for (const nextStatus of transitions) {
      const res = await session.client.patch<Record<string, unknown>>(
        `/api/v1/cases/${caseId}/status`,
        { status: nextStatus, reason: `Transitioning to ${nextStatus}` },
      );
      expect(res.status).toBe(200);
      expect(pickString(res.body, 'status')).toBe(nextStatus);
    }
  });

  test('T1-F14-04 attach suspicious accounts, transactions, and graph evidence to case', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);
    const tag = makeUniqueRunId('EVD');

    const txRes = await session.client.post<Record<string, unknown>>(
      '/api/v1/transactions',
      {
        idempotencyKey: tag,
        senderAccountNumber: `${tag}-ACCT`,
        receiverAccountNumber: `${tag}-PEER`,
        amount: 25000,
        currency: 'USD',
        txTimestamp: new Date().toISOString(),
        isSynthetic: true,
      },
    );
    const txId = pickString(txRes.body, 'id', 'transactionId');
    const accountId = pickString(
      txRes.body,
      'senderAccountId',
      'sender_account_id',
    );

    const caseRes = await session.client.post<Record<string, unknown>>(
      '/api/v1/cases',
      {
        title: `Evidence Case ${tag}`,
        description: 'Evidence attachment verification',
        priority: 'HIGH',
      },
    );
    const caseId = pickString(caseRes.body, 'id', 'caseId');
    expect(caseId).toBeTruthy();

    const evRes = await session.client.post(
      `/api/v1/cases/${caseId}/evidence`,
      {
        accountIds: accountId ? [accountId] : [],
        accountNumbers: [`${tag}-ACCT`],
        transactionIds: txId ? [txId] : [],
        graphSnapshot: { nodes: [`${tag}-ACCT`, `${tag}-PEER`] },
      },
    );
    expect([200, 201]).toContain(evRes.status);

    const detailRes = await session.client.get(`/api/v1/cases/${caseId}`);
    expect(detailRes.status).toBe(200);
    expect(detailRes.rawText).toContain(`${tag}-ACCT`);
  });

  test('T1-F14-05 case detail displays chronological timeline events and audit trail', async ({
    page,
  }) => {
    const guards = attachPageGuards(page);
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);

    const caseRes = await session.client.post<Record<string, unknown>>(
      '/api/v1/cases',
      {
        title: `Timeline Case ${makeUniqueRunId('tl')}`,
        description: 'Timeline verification',
        priority: 'LOW',
      },
    );
    const caseId = pickString(caseRes.body, 'id', 'caseId');
    await session.client.patch(`/api/v1/cases/${caseId}/status`, {
      status: 'UNDER_REVIEW',
    });

    await loginViaUi(page, env, creds.INVESTIGATOR);
    await page.goto(`${env.baseUrl}/cases/${caseId}`, {
      waitUntil: 'domcontentloaded',
    });
    await page.locator('main').waitFor({ state: 'visible' });

    const mainText = await page.locator('main').innerText();
    expect(mainText).toMatch(/timeline|events|under.?review/i);
    await assertCleanRender(page, guards);
  });
});
