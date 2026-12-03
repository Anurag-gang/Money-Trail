import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { loadEnvConfig } from '../helpers/env.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const e2eRoot = path.resolve(__dirname, '..');

function assert(condition, message) {
  if (!condition) {
    throw new Error(`Preflight failed: ${message}`);
  }
}

function checkNodeVersion() {
  const major = Number.parseInt(process.versions.node.split('.')[0] ?? '0', 10);
  assert(major >= 24, `Node >= 24 required, found ${process.versions.node}`);
  console.log(`[ok] Node version ${process.versions.node}`);
}

function checkRequiredFiles() {
  const required = [
    '.gitignore',
    'package.json',
    'tsconfig.json',
    'eslint.config.mjs',
    'playwright.config.ts',
    'helpers/env.ts',
    'helpers/api-client.ts',
    'helpers/auth.ts',
    'helpers/fixtures.ts',
    'helpers/sse.ts',
    'helpers/ui-guard.ts',
    'helpers/db-compose.ts',
    'tests/unit/env.test.ts',
    'tests/unit/fixtures.test.ts',
    'tests/unit/sse.test.ts',
    'tests/unit/ui-guard.test.ts',
    'tests/unit/api-client.test.ts',
    'tests/tier1',
    'tests/tier2',
    'tests/tier3',
    'tests/tier4',
  ];

  for (const rel of required) {
    const full = path.join(e2eRoot, rel);
    assert(fs.existsSync(full), `Missing required path: ${rel}`);
  }
  console.log(`[ok] All ${required.length} required structural paths present`);
}

function checkEnvDefaults() {
  const cfg = loadEnvConfig({ cwd: e2eRoot, env: {} });
  assert(
    cfg.webPort === 3001 && cfg.baseUrl === 'http://localhost:3001',
    `Unexpected default baseUrl: ${cfg.baseUrl}`,
  );
  assert(
    cfg.coreApiPort === 8081 && cfg.apiUrl === 'http://localhost:8081',
    `Unexpected default apiUrl: ${cfg.apiUrl}`,
  );
  assert(
    cfg.intelligenceApiPort === 8002 &&
      cfg.intelligenceApiUrl === 'http://localhost:8002',
    `Unexpected default intelligenceApiUrl: ${cfg.intelligenceApiUrl}`,
  );
  assert(cfg.postgresPort === 5433, `Unexpected postgresPort: ${cfg.postgresPort}`);
  assert(cfg.redisPort === 6380, `Unexpected redisPort: ${cfg.redisPort}`);
  console.log(
    `[ok] Env resolver defaults verified (web=${cfg.baseUrl}, core=${cfg.apiUrl}, intel=${cfg.intelligenceApiUrl})`,
  );
  return cfg;
}

function checkPlaywrightChromium() {
  const executable = chromium.executablePath();
  assert(
    executable && fs.existsSync(executable),
    `Cached Playwright Chromium executable missing at: ${executable}`,
  );
  console.log(`[ok] Cached Playwright Chromium found: ${executable}`);
}

function collectSpecsFromSuite(suite, bucket) {
  if (Array.isArray(suite.specs)) {
    for (const spec of suite.specs) {
      const file = spec.file ?? suite.file ?? 'unknown';
      const key = `${file}::${spec.line ?? 0}::${spec.title}`;
      bucket.add(key);
    }
  }
  if (Array.isArray(suite.suites)) {
    for (const child of suite.suites) {
      collectSpecsFromSuite(child, bucket);
    }
  }
}

function classifyTier(filePath) {
  const normalized = filePath.replace(/\\/g, '/');
  if (normalized.includes('tier1/')) return 'tier1';
  if (normalized.includes('tier2/')) return 'tier2';
  if (normalized.includes('tier3/')) return 'tier3';
  if (normalized.includes('tier4/')) return 'tier4';
  return 'other';
}

function checkTestCounts() {
  const cliPath = path.join(
    e2eRoot,
    'node_modules',
    '@playwright',
    'test',
    'cli.js',
  );
  assert(fs.existsSync(cliPath), `Playwright CLI not found at ${cliPath}`);

  const result = spawnSync(
    process.execPath,
    [cliPath, 'test', '--list', '--reporter=json'],
    {
      cwd: e2eRoot,
      encoding: 'utf8',
      maxBuffer: 20 * 1024 * 1024,
    },
  );

  assert(
    result.status === 0,
    `playwright test --list --reporter=json failed (exit ${result.status}): ${result.stderr}`,
  );

  const report = JSON.parse(result.stdout);
  const uniqueKeys = new Set();
  for (const suite of report.suites ?? []) {
    collectSpecsFromSuite(suite, uniqueKeys);
  }

  const counts = { tier1: 0, tier2: 0, tier3: 0, tier4: 0, other: 0 };
  for (const key of uniqueKeys) {
    const filePart = key.split('::')[0] ?? '';
    counts[classifyTier(filePart)] += 1;
  }

  const totalUnique = counts.tier1 + counts.tier2 + counts.tier3 + counts.tier4;
  console.log(
    `[ok] Unique E2E test counts: tier1=${counts.tier1}, tier2=${counts.tier2}, tier3=${counts.tier3}, tier4=${counts.tier4}, total=${totalUnique}`,
  );

  assert(counts.tier1 >= 90, `tier1 count ${counts.tier1} < 90`);
  assert(counts.tier2 >= 90, `tier2 count ${counts.tier2} < 90`);
  assert(counts.tier3 >= 18, `tier3 count ${counts.tier3} < 18`);
  assert(counts.tier4 >= 5, `tier4 count ${counts.tier4} < 5`);
  assert(totalUnique >= 203, `total unique tests ${totalUnique} < 203`);
}

async function probeLiveEndpoints(cfg) {
  const targets = [
    { name: 'web', url: `${cfg.baseUrl}/` },
    { name: 'core-api', url: `${cfg.apiUrl}/api/v1/health` },
    { name: 'intelligence-api', url: `${cfg.intelligenceApiUrl}/health` },
  ];

  for (const target of targets) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(target.url, { signal: controller.signal });
      assert(
        res.ok,
        `Live probe ${target.name} (${target.url}) returned HTTP ${res.status}`,
      );
      console.log(`[ok] Live ${target.name} reachable (${res.status}) -> ${target.url}`);
    } finally {
      clearTimeout(timer);
    }
  }
}

async function main() {
  const isLive = process.argv.includes('--live');
  checkNodeVersion();
  checkRequiredFiles();
  const cfg = checkEnvDefaults();
  checkPlaywrightChromium();
  checkTestCounts();

  if (isLive) {
    await probeLiveEndpoints(cfg);
  }
  console.log('verify-infra: ALL CHECKS PASSED');
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
