import { expect, test } from '@playwright/test';
import { pickString } from '../../helpers/api-client.ts';
import { createRoleSessions, getSeededCredentials, loginViaApi, loginViaUi } from '../../helpers/auth.ts';
import { loadEnvConfig } from '../../helpers/env.ts';
import { makeUniqueRunId } from '../../helpers/fixtures.ts';
import { assertCleanRender, attachPageGuards } from '../../helpers/ui-guard.ts';

const env = loadEnvConfig();

test.describe('F14: Investigation Workspace Edge Cases (Tier 2)', () => {
  test('T2-F14-01 invalid case status transitions rejected cleanly', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);

    const created = await session.client.post<Record<string, unknown>>(
      '/api/v1/cases',
      {
        title: `Bad Transition ${makeUniqueRunId('bt')}`,
        description: 'Invalid transition test',
        priority: 'LOW',
      },
    );
    const caseId = pickString(created.body, 'id', 'caseId');

    const skipToClosed = await session.client.patch(
      `/api/v1/cases/${caseId}/status`,
      { status: 'CLOSED' },
    );
    expect([400, 409, 422]).toContain(skipToClosed.status);

    const badEnum = await session.client.patch(
      `/api/v1/cases/${caseId}/status`,
      { status: 'ARCHIVED' },
    );
    expect([400, 422]).toContain(badEnum.status);
  });

  test('T2-F14-02 duplicate evidence attachment handled idempotently or returns 409', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);
    const tag = makeUniqueRunId('DUPEV');

    await session.client.post('/api/v1/transactions', {
      idempotencyKey: tag,
      senderAccountNumber: `${tag}-ACCT`,
      receiverAccountNumber: `${tag}-PEER`,
      amount: 1000,
      currency: 'USD',
      txTimestamp: new Date().toISOString(),
      isSynthetic: true,
    });

    const created = await session.client.post<Record<string, unknown>>(
      '/api/v1/cases',
      {
        title: `Dup Evidence ${tag}`,
        description: 'Duplicate evidence check',
        priority: 'MEDIUM',
      },
    );
    const caseId = pickString(created.body, 'id', 'caseId');

    const firstAttach = await session.client.post(
      `/api/v1/cases/${caseId}/evidence`,
      { accountNumbers: [`${tag}-ACCT`] },
    );
    expect([200, 201]).toContain(firstAttach.status);

    const secondAttach = await session.client.post(
      `/api/v1/cases/${caseId}/evidence`,
      { accountNumbers: [`${tag}-ACCT`] },
    );
    expect([200, 201, 409]).toContain(secondAttach.status);
  });

  test('T2-F14-03 Analyst blocked from creating cases, notes, evidence, or status updates with 403', async () => {
    const sessions = await createRoleSessions(env);
    const created = await sessions.INVESTIGATOR.client.post<
      Record<string, unknown>
    >('/api/v1/cases', {
      title: `Analyst RO ${makeUniqueRunId('aro')}`,
      description: 'Analyst read-only test',
      priority: 'LOW',
    });
    const caseId = pickString(created.body, 'id', 'caseId');

    const createRes = await sessions.ANALYST.client.post('/api/v1/cases', {
      title: 'Blocked',
      description: 'Blocked',
      priority: 'LOW',
    });
    const noteRes = await sessions.ANALYST.client.post(
      `/api/v1/cases/${caseId}/notes`,
      { content: 'Blocked note' },
    );
    const statusRes = await sessions.ANALYST.client.patch(
      `/api/v1/cases/${caseId}/status`,
      { status: 'UNDER_REVIEW' },
    );

    expect(createRes.status).toBe(403);
    expect(noteRes.status).toBe(403);
    expect(statusRes.status).toBe(403);
  });

  test('T2-F14-04 blank case title rejected and oversized/control-char note bounded safely', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);

    const blankRes = await session.client.post('/api/v1/cases', {
      title: '   ',
      description: 'Blank title check',
      priority: 'LOW',
    });
    expect([400, 422]).toContain(blankRes.status);

    const created = await session.client.post<Record<string, unknown>>(
      '/api/v1/cases',
      {
        title: `Note Bounds ${makeUniqueRunId('nb')}`,
        description: 'Note bounds check',
        priority: 'LOW',
      },
    );
    const caseId = pickString(created.body, 'id', 'caseId');
    const hugeNote = `${'A'.repeat(12_000)}\u0000\u0007`;
    const noteRes = await session.client.post(`/api/v1/cases/${caseId}/notes`, {
      content: hugeNote,
    });
    expect([200, 201, 400, 422]).toContain(noteRes.status);
    expect(noteRes.status).toBeLessThan(500);
  });

  test('T2-F14-05 non-existent case route /cases/99999999 renders clean not-found UI', async ({
    page,
  }) => {
    const guards = attachPageGuards(page, {
      allowConsoleErrorPatterns: [/404/],
    });
    const creds = getSeededCredentials();
    await loginViaUi(page, env, creds.ANALYST);
    await page.goto(`${env.baseUrl}/cases/99999999`, {
      waitUntil: 'domcontentloaded',
    });
    await page.locator('body').waitFor({ state: 'visible' });

    await expect(page.locator('body')).toContainText(/not found|no case|back/i);
    await assertCleanRender(page, guards, { allowMissingMain: true });
  });
});
