import { expect, test } from '@playwright/test';
import {
  listWorkspaceFiles,
  readWorkspaceFile,
  runCompose,
  scanForPotentialSecrets,
} from '../../helpers/db-compose.ts';
import { loadEnvConfig } from '../../helpers/env.ts';
import fs from 'node:fs';

const env = loadEnvConfig();

function extractServiceBlock(compose: string, serviceName: string): string {
  const lines = compose.split(/\r?\n/);
  const headerRe = new RegExp(`^ {2}${serviceName}:(?:\\s*(?:#.*)?)?$`);
  const startIdx = lines.findIndex((line) => headerRe.test(line));
  if (startIdx === -1) {
    return '';
  }
  let endIdx = lines.length;
  for (let i = startIdx + 1; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    if (/^ {2}[a-z0-9_-]+:/.test(line) || /^\S/.test(line)) {
      endIdx = i;
      break;
    }
  }
  return lines.slice(startIdx, endIdx).join('\n');
}

test.describe('F01: Docker & Compose Edge Cases (Tier 2)', () => {
  test('T2-F01-01 no hardcoded production secrets in Compose, .env.example, or scripts', () => {
    const compose = readWorkspaceFile(env, 'docker-compose.yml');
    const envExample = readWorkspaceFile(env, '.env.example');
    const scriptFiles = listWorkspaceFiles(env, 'scripts');

    const contents = [
      compose,
      envExample,
      ...scriptFiles.map((f) => fs.readFileSync(f, 'utf8')),
    ].join('\n');

    expect(scanForPotentialSecrets(contents)).toEqual([]);
    expect(envExample.toLowerCase()).not.toContain('sk-live');
  });

  test('T2-F01-02 core profile resolves cleanly without optional profiles', () => {
    const res = runCompose(env, ['--profile', 'core', 'config', '--services']);
    expect(res.exitCode, res.stderr).toBe(0);
    const services = res.stdout
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    expect(services).toContain('core-api');
    expect(services).toContain('postgres');
  });

  test('T2-F01-03 ollama-init does not block core-api or web startup health', () => {
    const compose = readWorkspaceFile(env, 'docker-compose.yml');

    const coreSection = extractServiceBlock(compose, 'core-api');
    const webSection = extractServiceBlock(compose, 'web');
    const intelSection = extractServiceBlock(compose, 'intelligence-api');
    const ollamaInitSection = extractServiceBlock(compose, 'ollama-init');

    expect(coreSection.length).toBeGreaterThan(0);
    expect(webSection.length).toBeGreaterThan(0);
    expect(intelSection.length).toBeGreaterThan(0);
    expect(ollamaInitSection.length).toBeGreaterThan(0);

    expect(coreSection).toMatch(/depends_on:/);
    expect(webSection).toMatch(/depends_on:/);
    expect(intelSection).toMatch(/depends_on:/);

    const blockingOllamaInit =
      /ollama-init:\s*\r?\n\s*condition:\s*(service_healthy|service_completed_successfully|service_started)|-\s*ollama-init\b/i;
    expect(coreSection).not.toMatch(blockingOllamaInit);
    expect(webSection).not.toMatch(blockingOllamaInit);
    expect(intelSection).not.toMatch(blockingOllamaInit);
    expect(ollamaInitSection).toMatch(/restart:\s*["']?no["']?/i);
  });

  test('T2-F01-04 WEB_PORT and CORE_API_PORT overrides dynamically alter rendered Compose config', () => {
    const res = runCompose(env, ['config'], {
      WEB_PORT: '3999',
      CORE_API_PORT: '8999',
    });
    expect(res.exitCode, res.stderr).toBe(0);
    expect(res.stdout).toContain('3999');
    expect(res.stdout).toContain('8999');
  });

  test('T2-F01-05 heavy containers configure bounded memory limits and JVM heap caps', () => {
    const compose = readWorkspaceFile(env, 'docker-compose.yml');
    expect(compose).toMatch(/mem_limit|memory:/i);
    expect(compose).toMatch(/-Xmx/i);
  });
});
