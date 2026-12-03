import { expect, test } from '@playwright/test';
import { extractItems, pickString } from '../../helpers/api-client.ts';
import { getSeededCredentials, loginViaApi } from '../../helpers/auth.ts';
import { loadEnvConfig } from '../../helpers/env.ts';
import {
  CSV_INJECTION_PAYLOADS,
  isCsvCellNeutralized,
  makeUniqueRunId,
  parseCsvRows,
} from '../../helpers/fixtures.ts';

const env = loadEnvConfig();

test.describe('F16: Reporting & Audit Edge Cases (Tier 2)', () => {
  test('T2-F16-01 report CSV exports neutralize CSV injection payloads in case/entity fields', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);
    const tag = makeUniqueRunId('RPTSEC');

    const caseRes = await session.client.post<Record<string, unknown>>(
      '/api/v1/cases',
      {
        title: `${tag} =CMD|"/C calc"!A0`,
        description: '+SUM(1,2) -2+3 @SUM(1+1)',
        priority: 'HIGH',
      },
    );
    expect([200, 201]).toContain(caseRes.status);
    const caseId = pickString(caseRes.body, 'id', 'caseId');

    await session.client.post(`/api/v1/cases/${caseId}/notes`, {
      content: CSV_INJECTION_PAYLOADS[0],
    });

    const exportRes = await session.client.get('/api/v1/reports/export', {
      query: { category: 'investigations', format: 'csv' },
    });
    expect(exportRes.status).toBe(200);
    for (const row of parseCsvRows(exportRes.rawText).slice(1)) {
      for (const cell of row) {
        expect(isCsvCellNeutralized(cell)).toBe(true);
      }
    }
  });

  test('T2-F16-02 invalid report category or unsupported format returns 400 or 422', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.ANALYST);

    const badCat = await session.client.get('/api/v1/reports/export', {
      query: { category: 'UNKNOWN_CATEGORY', format: 'csv' },
    });
    const badFmt = await session.client.get('/api/v1/reports/export', {
      query: { category: 'account_risk', format: 'exe' },
    });

    expect([400, 422]).toContain(badCat.status);
    expect([400, 422]).toContain(badFmt.status);
  });

  test('T2-F16-03 Analyst blocked from full /api/v1/audit-logs and Audit Logs report export with 403', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.ANALYST);

    const logsRes = await session.client.get('/api/v1/audit-logs');
    const reportRes = await session.client.get('/api/v1/reports/export', {
      query: { category: 'audit_logs', format: 'csv' },
    });

    expect(logsRes.status).toBe(403);
    expect(reportRes.status).toBe(403);
  });

  test('T2-F16-04 empty future date-range report generates valid empty CSV and %PDF- without 500', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.ANALYST);

    const csvRes = await session.client.get('/api/v1/reports/export', {
      query: {
        category: 'transaction_trails',
        format: 'csv',
        from: '2099-01-01T00:00:00Z',
        to: '2099-01-02T00:00:00Z',
      },
    });
    expect(csvRes.status).toBe(200);
    expect(parseCsvRows(csvRes.rawText).length).toBeGreaterThanOrEqual(1);

    const pdfRes = await session.client.get('/api/v1/reports/export', {
      query: {
        category: 'transaction_trails',
        format: 'pdf',
        from: '2099-01-01T00:00:00Z',
        to: '2099-01-02T00:00:00Z',
      },
    });
    expect(pdfRes.status).toBe(200);
    expect(new TextDecoder('ascii').decode(pdfRes.bytes.slice(0, 5))).toBe(
      '%PDF-',
    );
  });

  test('T2-F16-05 audit_logs API rejects PUT, PATCH, and DELETE mutations', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.ADMIN);

    const logsRes = await session.client.get<unknown>('/api/v1/audit-logs', {
      query: { size: 5 },
    });
    expect(logsRes.status).toBe(200);
    const items = extractItems(logsRes.body);
    expect(items.length).toBeGreaterThanOrEqual(1);
    const auditId = pickString(items[0] ?? {}, 'id', 'auditLogId');
    expect(auditId).toBeTruthy();

    const putRes = await session.client.put(`/api/v1/audit-logs/${auditId}`, {
      action: 'MUTATED',
    });
    const patchRes = await session.client.patch(
      `/api/v1/audit-logs/${auditId}`,
      { action: 'MUTATED' },
    );
    const delRes = await session.client.delete(`/api/v1/audit-logs/${auditId}`);

    expect([403, 404, 405]).toContain(putRes.status);
    expect([403, 404, 405]).toContain(patchRes.status);
    expect([403, 404, 405]).toContain(delRes.status);
  });
});
