import { expect, test } from '@playwright/test';
import { getSeededCredentials, loginViaApi } from '../../helpers/auth.ts';
import { runPostgresSql } from '../../helpers/db-compose.ts';
import { loadEnvConfig } from '../../helpers/env.ts';
import { makeUniqueRunId } from '../../helpers/fixtures.ts';

const env = loadEnvConfig();

test.describe('F02: PostgreSQL Schema & Constraints Edge Cases (Tier 2)', () => {
  test('T2-F02-01 audit_logs rejects SQL UPDATE and DELETE operations via DB rule/trigger', async () => {
    const creds = getSeededCredentials();
    await loginViaApi(env, creds.ADMIN);

    const idRes = runPostgresSql(
      env,
      'SELECT id FROM audit_logs ORDER BY created_at DESC LIMIT 1;',
    );
    expect(idRes.exitCode, idRes.stderr).toBe(0);
    const auditId = idRes.stdout.trim();
    expect(auditId.length).toBeGreaterThan(0);

    const updRes = runPostgresSql(
      env,
      `UPDATE audit_logs SET action = 'TAMPERED' WHERE id = '${auditId}';`,
    );
    const delRes = runPostgresSql(
      env,
      `DELETE FROM audit_logs WHERE id = '${auditId}';`,
    );

    const verifyRes = runPostgresSql(
      env,
      `SELECT action FROM audit_logs WHERE id = '${auditId}';`,
    );
    expect(verifyRes.stdout.trim()).not.toBe('TAMPERED');
    expect(verifyRes.stdout.trim().length).toBeGreaterThan(0);
    expect(updRes.exitCode !== 0 || delRes.exitCode !== 0 || verifyRes.stdout.trim() !== 'TAMPERED').toBe(true);
  });

  test('T2-F02-02 transactions.amount CHECK (amount > 0) rejects zero and negative amounts', () => {
    const zeroRes = runPostgresSql(
      env,
      "INSERT INTO transactions (idempotency_key, sender_account_id, receiver_account_id, amount, currency, tx_timestamp) VALUES ('bad-zero', (SELECT id FROM accounts LIMIT 1), (SELECT id FROM accounts LIMIT 1), 0, 'USD', NOW());",
    );
    const negRes = runPostgresSql(
      env,
      "INSERT INTO transactions (idempotency_key, sender_account_id, receiver_account_id, amount, currency, tx_timestamp) VALUES ('bad-neg', (SELECT id FROM accounts LIMIT 1), (SELECT id FROM accounts LIMIT 1), -50.00, 'USD', NOW());",
    );
    expect(zeroRes.exitCode).not.toBe(0);
    expect(negRes.exitCode).not.toBe(0);
  });

  test('T2-F02-03 duplicate idempotency_key prevents duplicate transaction row', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);
    const idemKey = makeUniqueRunId('dup-idem');

    const payload = {
      idempotencyKey: idemKey,
      senderAccountNumber: `${idemKey}-S`,
      receiverAccountNumber: `${idemKey}-R`,
      amount: 777.77,
      currency: 'USD',
      txTimestamp: new Date().toISOString(),
      isSynthetic: true,
    };

    const first = await session.client.post('/api/v1/transactions', payload);
    expect([200, 201]).toContain(first.status);

    const second = await session.client.post('/api/v1/transactions', payload);
    expect([200, 409]).toContain(second.status);

    const countRes = runPostgresSql(
      env,
      `SELECT count(*) FROM transactions WHERE idempotency_key = '${idemKey}';`,
    );
    expect(countRes.stdout.trim()).toBe('1');
  });

  test('T2-F02-04 duplicate (investigation_id, account_id) blocked by composite UNIQUE constraint', () => {
    const sql =
      "INSERT INTO investigation_accounts (investigation_id, account_id) SELECT i.id, a.id FROM investigations i, accounts a LIMIT 1;";
    runPostgresSql(env, sql);
    const dupRes = runPostgresSql(
      env,
      `DO $$ DECLARE v_inv UUID; v_acc UUID; BEGIN SELECT id INTO v_inv FROM investigations LIMIT 1; SELECT id INTO v_acc FROM accounts LIMIT 1; INSERT INTO investigation_accounts (investigation_id, account_id) VALUES (v_inv, v_acc); END $$;`,
    );
    expect(dupRes.exitCode).not.toBe(0);
  });

  test('T2-F02-05 invalid investigation status rejected by CHECK constraint', () => {
    const res = runPostgresSql(
      env,
      `INSERT INTO investigations (case_number, title, status) VALUES ('${makeUniqueRunId('BADCASE')}', 'Invalid status test', 'INVALID_STATUS');`,
    );
    expect(res.exitCode).not.toBe(0);
  });
});
