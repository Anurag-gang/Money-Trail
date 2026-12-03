import { expect, test } from '@playwright/test';
import { isRecord, pickNumber, pickString } from '../../helpers/api-client.ts';
import { loginViaApi, getSeededCredentials } from '../../helpers/auth.ts';
import {
  listWorkspaceFiles,
  runPostgresSql,
} from '../../helpers/db-compose.ts';
import { loadEnvConfig } from '../../helpers/env.ts';
import {
  makeUniqueRunId,
  REQUIRED_10_DETECTION_RULE_CODES,
} from '../../helpers/fixtures.ts';
import fs from 'node:fs';

const env = loadEnvConfig();

const EXPECTED_16_TABLES = [
  'roles',
  'users',
  'customers',
  'accounts',
  'transactions',
  'detection_rules',
  'model_versions',
  'detection_results',
  'fraud_alerts',
  'investigations',
  'investigation_accounts',
  'investigation_transactions',
  'investigation_notes',
  'investigation_events',
  'audit_logs',
  'simulation_scenarios',
] as const;

test.describe('F02: PostgreSQL 16-Table Schema & Flyway Migrations (Tier 1)', () => {
  test('T1-F02-01 Flyway migration files define all 16 required tables', () => {
    const migrationFiles = listWorkspaceFiles(
      env,
      'services/core-api/src/main/resources/db/migration',
      '.sql',
    );
    expect(migrationFiles.length).toBeGreaterThanOrEqual(1);

    const combinedSql = migrationFiles
      .map((file) => fs.readFileSync(file, 'utf8').toLowerCase())
      .join('\n');

    for (const table of EXPECTED_16_TABLES) {
      expect(
        combinedSql,
        `Missing CREATE TABLE for ${table}`,
      ).toMatch(new RegExp(`create\\s+table\\s+(if\\s+not\\s+exists\\s+)?${table}\\b`, 'i'));
    }
  });

  test('T1-F02-02 live PostgreSQL schema has all 16 tables and successful Flyway history', () => {
    const tablesRes = runPostgresSql(
      env,
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name;",
    );
    expect(tablesRes.exitCode, tablesRes.stderr).toBe(0);

    const presentTables = tablesRes.stdout
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);

    for (const table of EXPECTED_16_TABLES) {
      expect(presentTables).toContain(table);
    }

    const flywayRes = runPostgresSql(
      env,
      'SELECT count(*) FROM flyway_schema_history WHERE success = false;',
    );
    expect(flywayRes.exitCode, flywayRes.stderr).toBe(0);
    expect(flywayRes.stdout.trim()).toBe('0');
  });

  test('T1-F02-03 seeded 3 RBAC roles and 10 detection rules exist in DB', () => {
    const rolesRes = runPostgresSql(env, 'SELECT upper(name) FROM roles;');
    expect(rolesRes.exitCode, rolesRes.stderr).toBe(0);
    const roles = rolesRes.stdout.toUpperCase();
    expect(roles).toMatch(/ADMIN|ADMINISTRATOR/);
    expect(roles).toMatch(/INVESTIGATOR/);
    expect(roles).toMatch(/ANALYST/);

    const rulesRes = runPostgresSql(
      env,
      'SELECT lower(rule_code) FROM detection_rules;',
    );
    expect(rulesRes.exitCode, rulesRes.stderr).toBe(0);
    const rulesText = rulesRes.stdout.toLowerCase();
    for (const code of REQUIRED_10_DETECTION_RULE_CODES) {
      expect(rulesText).toContain(code);
    }
  });

  test('T1-F02-04 required unique constraints and composite timestamp indexes exist', () => {
    const idxRes = runPostgresSql(
      env,
      "SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'public';",
    );
    expect(idxRes.exitCode, idxRes.stderr).toBe(0);
    const idxLower = idxRes.stdout.toLowerCase();

    expect(idxLower).toContain('idempotency_key');
    expect(idxLower).toContain('account_number');
    expect(idxLower).toContain('case_number');
    expect(idxLower).toContain('sender_account_id');
    expect(idxLower).toContain('receiver_account_id');
    expect(idxLower).toContain('tx_timestamp');
  });

  test('T1-F02-05 transaction persistence round-trip preserves NUMERIC(19,4) precision', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);
    const idemKey = makeUniqueRunId('f02-roundtrip');

    const createRes = await session.client.post<Record<string, unknown>>(
      '/api/v1/transactions',
      {
        idempotencyKey: idemKey,
        senderAccountNumber: 'E2E-F02-SENDER-01',
        receiverAccountNumber: 'E2E-F02-RECEIVER-01',
        amount: 12345.6789,
        currency: 'USD',
        txTimestamp: new Date().toISOString(),
        isSynthetic: true,
        description: 'F02 persistence precision check',
      },
    );
    expect([200, 201]).toContain(createRes.status);
    expect(isRecord(createRes.body)).toBe(true);

    const listRes = await session.client.get<unknown>('/api/v1/transactions', {
      query: { search: 'E2E-F02-SENDER-01', size: 20 },
    });
    expect(listRes.status).toBe(200);
    const serialized = JSON.stringify(listRes.body);
    expect(serialized).toContain('E2E-F02-SENDER-01');
    const createdAmount = pickNumber(
      createRes.body,
      'amount',
    );
    expect(createdAmount).toBeCloseTo(12345.6789, 4);
    const currency = pickString(createRes.body, 'currency');
    expect(currency).toBe('USD');
  });
});
