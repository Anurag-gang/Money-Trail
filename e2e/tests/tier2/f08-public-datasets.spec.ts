import { expect, test } from '@playwright/test';
import { extractItems, pickString } from '../../helpers/api-client.ts';
import { getSeededCredentials, loginViaApi } from '../../helpers/auth.ts';
import { readWorkspaceFile, runCommandSync } from '../../helpers/db-compose.ts';
import { loadEnvConfig } from '../../helpers/env.ts';
import { buildAmlSimHiSmallCsv, makeUniqueRunId } from '../../helpers/fixtures.ts';

const env = loadEnvConfig();

test.describe('F08: Public Datasets Pipeline Edge Cases (Tier 2)', () => {
  test('T2-F08-01 HI-Small_Trans.csv duplicate Account header preserves distinct sender and receiver', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);
    const tag = makeUniqueRunId('HIS');

    const csv = buildAmlSimHiSmallCsv([
      {
        timestamp: '2026/11/05 09:30',
        fromBank: '001',
        fromAccount: `${tag}-SENDER-01`,
        toBank: '002',
        toAccount: `${tag}-RECEIVER-02`,
        amountReceived: 7500,
        receivingCurrency: 'US Dollar',
        amountPaid: 7500,
        paymentCurrency: 'US Dollar',
        paymentFormat: 'Wire',
        isLaundering: 1,
      },
    ]);

    const importRes = await session.client.uploadCsv(
      '/api/v1/datasets/import',
      `${tag}_HI-Small_Trans.csv`,
      csv,
      { datasetType: 'amlsim' },
    );
    expect([200, 201]).toContain(importRes.status);

    const txRes = await session.client.get<unknown>('/api/v1/transactions', {
      query: { search: `${tag}-SENDER-01`, size: 10 },
    });
    expect(txRes.status).toBe(200);
    const items = extractItems(txRes.body);
    expect(items.length).toBeGreaterThanOrEqual(1);
    const tx = items[0] as Record<string, unknown>;
    const sender = pickString(
      tx,
      'senderAccountNumber',
      'sender_account_number',
      'senderAccount',
      'senderAccountId',
    );
    const receiver = pickString(
      tx,
      'receiverAccountNumber',
      'receiver_account_number',
      'receiverAccount',
      'receiverAccountId',
    );
    expect(sender).toBeTruthy();
    expect(receiver).toBeTruthy();
    expect(sender).not.toBe(receiver);
  });

  test('T2-F08-02 missing required dataset columns rejected with 400 or 422', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);

    const malformedCsv = 'step,type,unexpected_col\n1,TRANSFER,42\n';
    const res = await session.client.uploadCsv(
      '/api/v1/datasets/import',
      'broken_paysim.csv',
      malformedCsv,
      { datasetType: 'paysim' },
    );
    expect([400, 422]).toContain(res.status);
  });

  test('T2-F08-03 dataset checksum verifier fails non-zero on mismatched SHA256', () => {
    const scriptText = readWorkspaceFile(env, 'scripts/fetch_datasets.py');
    expect(scriptText.toLowerCase()).toContain('sha256');

    const res = runCommandSync(
      'python',
      ['scripts/fetch_datasets.py', '--verify-checksum', '00000000deadbeef'],
      env.workspaceRoot,
    );
    expect(res.exitCode).not.toBe(0);
  });

  test('T2-F08-04 Analyst role blocked from dataset import with 403', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.ANALYST);

    const res = await session.client.uploadCsv(
      '/api/v1/datasets/import',
      'denied.csv',
      'step,type,amount,nameOrig,oldbalanceOrg,newbalanceOrig,nameDest,oldbalanceDest,newbalanceDest,isFraud,isFlaggedFraud\n',
      { datasetType: 'paysim' },
    );
    expect(res.status).toBe(403);
  });

  test('T2-F08-05 root .gitignore ignores data/raw/ to exclude large public CSVs from Git', () => {
    const gitignore = readWorkspaceFile(env, '.gitignore');
    expect(gitignore).toMatch(/data\/raw\/?/);
  });
});
