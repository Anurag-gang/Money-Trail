import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { loadEnvConfig, parseDotEnvContent } from '../../helpers/env.ts';

describe('env helper', () => {
  it('parses CRLF dotenv content with quotes, export prefixes, and comments', () => {
    const raw = [
      '# header comment',
      'WEB_PORT=3001',
      'export CORE_API_PORT="8081"',
      "POSTGRES_PASSWORD='local_dev_pw' # inline comment",
      'COMPOSE_PROFILES=core,intelligence,observability,ai',
      '',
    ].join('\r\n');

    const parsed = parseDotEnvContent(raw);
    assert.equal(parsed['WEB_PORT'], '3001');
    assert.equal(parsed['CORE_API_PORT'], '8081');
    assert.equal(parsed['POSTGRES_PASSWORD'], 'local_dev_pw');
    assert.equal(
      parsed['COMPOSE_PROFILES'],
      'core,intelligence,observability,ai',
    );
  });

  it('loads default non-colliding ports and respects .env and runtime overrides', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-env-test-'));
    try {
      const e2eDir = path.join(tmpDir, 'e2e');
      fs.mkdirSync(e2eDir, { recursive: true });
      fs.writeFileSync(
        path.join(tmpDir, '.env.example'),
        'WEB_PORT=3001\nCORE_API_PORT=8081\nINTELLIGENCE_API_PORT=8002\n',
      );
      fs.writeFileSync(
        path.join(tmpDir, '.env'),
        'WEB_PORT=3111\nPOSTGRES_PORT=5555\n',
      );

      const cfg = loadEnvConfig({
        cwd: e2eDir,
        env: { INTELLIGENCE_API_PORT: '8999' },
      });

      assert.equal(cfg.baseUrl, 'http://localhost:3111');
      assert.equal(cfg.apiUrl, 'http://localhost:8081');
      assert.equal(cfg.intelligenceApiUrl, 'http://localhost:8999');
      assert.equal(cfg.postgresPort, 5555);
      assert.equal(cfg.redisPort, 6380);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('ignores Docker-internal URLs from .env.example/.env and honors E2E_*_URL overrides', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-env-docker-'));
    try {
      const e2eDir = path.join(tmpDir, 'e2e');
      fs.mkdirSync(e2eDir, { recursive: true });
      fs.writeFileSync(
        path.join(tmpDir, '.env.example'),
        [
          'WEB_PORT=3001',
          'CORE_API_PORT=8081',
          'INTELLIGENCE_API_PORT=8002',
          'CORE_API_INTERNAL_URL=http://core-api:8080',
          'INTELLIGENCE_API_URL=http://intelligence-api:8000',
        ].join('\n'),
      );
      fs.writeFileSync(
        path.join(tmpDir, '.env'),
        'CORE_API_URL=http://core-api:8080\nNEXT_PUBLIC_APP_URL=http://web:3000\n',
      );

      const hostCfg = loadEnvConfig({
        cwd: e2eDir,
        env: { INTELLIGENCE_API_URL: 'http://intelligence-api:8000' },
      });
      assert.equal(hostCfg.baseUrl, 'http://localhost:3001');
      assert.equal(hostCfg.apiUrl, 'http://localhost:8081');
      assert.equal(hostCfg.intelligenceApiUrl, 'http://localhost:8002');

      const overrideCfg = loadEnvConfig({
        cwd: e2eDir,
        env: {
          E2E_BASE_URL: 'http://127.0.0.1:4301/',
          E2E_API_URL: 'http://127.0.0.1:4801///',
          E2E_INTELLIGENCE_API_URL: 'http://127.0.0.1:4802/',
        },
      });
      assert.equal(overrideCfg.baseUrl, 'http://127.0.0.1:4301');
      assert.equal(overrideCfg.apiUrl, 'http://127.0.0.1:4801');
      assert.equal(overrideCfg.intelligenceApiUrl, 'http://127.0.0.1:4802');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('treats empty URLs and malformed ports as unset and falls back to defaults', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-env-empty-'));
    try {
      const e2eDir = path.join(tmpDir, 'e2e');
      fs.mkdirSync(e2eDir, { recursive: true });
      fs.writeFileSync(
        path.join(tmpDir, '.env.example'),
        [
          'BASE_URL=""',
          'API_URL="   "',
          'INTELLIGENCE_API_URL=""',
          'WEB_PORT=3999abc',
          'CORE_API_PORT=0',
          'INTELLIGENCE_API_PORT=70000',
          'POSTGRES_DB=""',
          'INTERNAL_SERVICE_TOKEN=""',
        ].join('\n'),
      );

      const cfg = loadEnvConfig({ cwd: e2eDir, env: {} });
      assert.equal(cfg.webPort, 3001);
      assert.equal(cfg.coreApiPort, 8081);
      assert.equal(cfg.intelligenceApiPort, 8002);
      assert.equal(cfg.baseUrl, 'http://localhost:3001');
      assert.equal(cfg.apiUrl, 'http://localhost:8081');
      assert.equal(cfg.intelligenceApiUrl, 'http://localhost:8002');
      assert.equal(cfg.postgresDb, 'moneytrail');
      assert.equal(cfg.internalServiceToken, 'moneytrail-local-internal-token');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('parses escaped trailing backslashes, escaped quotes, literal \\n, and empty strings in dotenv', () => {
    const raw = [
      'A="trailing_backslash\\\\"',
      'B="hello \\"world\\""',
      'C="literal\\\\n"',
      'EMPTY=""',
    ].join('\n');

    const parsed = parseDotEnvContent(raw);
    assert.equal(parsed['A'], 'trailing_backslash\\');
    assert.equal(parsed['B'], 'hello "world"');
    assert.equal(parsed['C'], 'literal\\n');
    assert.equal(parsed['EMPTY'], '');
  });
});
