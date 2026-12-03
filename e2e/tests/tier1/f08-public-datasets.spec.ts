import { expect, test } from '@playwright/test';
import { getSeededCredentials, loginViaApi } from '../../helpers/auth.ts';
import {
  checkFetchDatasetsCli,
  listWorkspaceFiles,
  readWorkspaceFile,
  workspaceFileExists,
} from '../../helpers/db-compose.ts';
import { loadEnvConfig } from '../../helpers/env.ts';
import {
  buildAmlSimHiSmallCsv,
  buildPaySimCsv,
} from '../../helpers/fixtures.ts';

const env = loadEnvConfig();

test.describe('F08: Public Datasets Pipeline (PaySim & IBM AMLSim) (Tier 1)', () => {
  test('T1-F08-01 committed deterministic fixtures exist under data/fixtures/', () => {
    const fixtureFiles = listWorkspaceFiles(env, 'data/fixtures');
    expect(fixtureFiles.length).toBeGreaterThanOrEqual(2);
    const joined = fixtureFiles.join('\n').toLowerCase();
    expect(joined).toMatch(/paysim/);
    expect(joined).toMatch(/amlsim|hi-small|hi_small/);
  });

  test('T1-F08-02 scripts/fetch_datasets.py defines public URLs and SHA256 verification', () => {
    expect(workspaceFileExists(env, 'scripts/fetch_datasets.py')).toBe(true);
    const scriptText = readWorkspaceFile(env, 'scripts/fetch_datasets.py');

    expect(scriptText.toLowerCase()).toContain('sha256');
    expect(scriptText).toMatch(/huggingface\.co|github\.com|raw\.githubusercontent\.com/i);

    const check = checkFetchDatasetsCli(env, scriptText);
    expect(check.output).toMatch(/paysim|amlsim|argparse|verify/);
  });

  test('T1-F08-03 PaySim fixture import persists CASH_OUT/TRANSFER records via API', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);

    const paysimCsv = buildPaySimCsv([
      {
        step: 1,
        type: 'TRANSFER',
        amount: 45000.0,
        nameOrig: 'PS-ORIG-1001',
        oldbalanceOrg: 45000.0,
        newbalanceOrig: 0.0,
        nameDest: 'PS-DEST-2001',
        oldbalanceDest: 0.0,
        newbalanceDest: 45000.0,
        isFraud: 1,
        isFlaggedFraud: 0,
      },
      {
        step: 2,
        type: 'CASH_OUT',
        amount: 45000.0,
        nameOrig: 'PS-DEST-2001',
        oldbalanceOrg: 45000.0,
        newbalanceOrig: 0.0,
        nameDest: 'PS-CASH-3001',
        oldbalanceDest: 0.0,
        newbalanceDest: 45000.0,
        isFraud: 1,
        isFlaggedFraud: 0,
      },
    ]);

    const res = await session.client.uploadCsv(
      '/api/v1/datasets/import',
      'paysim_e2e.csv',
      paysimCsv,
      { datasetType: 'paysim' },
    );
    expect([200, 201]).toContain(res.status);

    const txRes = await session.client.get('/api/v1/transactions', {
      query: { search: 'PS-ORIG-1001', size: 10 },
    });
    expect(txRes.status).toBe(200);
    expect(txRes.rawText).toContain('PS-ORIG-1001');
  });

  test('T1-F08-04 IBM AMLSim fixture import ingests records and fraud labels via API', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);

    const amlCsv = buildAmlSimHiSmallCsv([
      {
        timestamp: '2026/11/01 12:15',
        fromBank: '011',
        fromAccount: 'AML-SRC-101',
        toBank: '022',
        toAccount: 'AML-DST-202',
        amountReceived: 9200.0,
        receivingCurrency: 'US Dollar',
        amountPaid: 9200.0,
        paymentCurrency: 'US Dollar',
        paymentFormat: 'ACH',
        isLaundering: 1,
      },
    ]);

    const res = await session.client.uploadCsv(
      '/api/v1/datasets/import',
      'HI-Small_Trans_e2e.csv',
      amlCsv,
      { datasetType: 'amlsim' },
    );
    expect([200, 201]).toContain(res.status);

    const txRes = await session.client.get('/api/v1/transactions', {
      query: { search: 'AML-SRC-101', size: 10 },
    });
    expect(txRes.status).toBe(200);
    expect(txRes.rawText).toContain('AML-SRC-101');
    expect(txRes.rawText).toContain('AML-DST-202');
  });

  test('T1-F08-05 documentation attributes PaySim and IBM AMLSim licenses and preprocessing', () => {
    const readme = readWorkspaceFile(env, 'README.md');
    const manual = readWorkspaceFile(env, 'MANUAL_SETUP.md');
    const combined = `${readme}\n${manual}`;

    expect(combined).toMatch(/PaySim/i);
    expect(combined).toMatch(/AMLSim/i);
    expect(combined).toMatch(/CC BY-SA|Apache-2\.0|CDLA/i);
    expect(combined).toMatch(/Kaggle/i);
  });
});
