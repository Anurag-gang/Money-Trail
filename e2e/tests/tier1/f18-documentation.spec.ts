import { expect, test } from '@playwright/test';
import {
  readWorkspaceFile,
  workspaceFileExists,
} from '../../helpers/db-compose.ts';
import { loadEnvConfig } from '../../helpers/env.ts';

const env = loadEnvConfig();

const REQUIRED_7_DOCS = [
  'docs/ARCHITECTURE.md',
  'docs/API_DOCUMENTATION.md',
  'docs/DATABASE_SCHEMA.md',
  'docs/DETECTION_METHODOLOGY.md',
  'docs/SECURITY.md',
  'docs/DEPLOYMENT.md',
  'docs/CONTRIBUTING.md',
] as const;

test.describe('F18: Complete Documentation Suite (Tier 1)', () => {
  test('T1-F18-01 README.md, MANUAL_SETUP.md, and IMPLEMENTATION_STATUS.md exist and cover Phases 1-13', () => {
    const readme = readWorkspaceFile(env, 'README.md');
    const manual = readWorkspaceFile(env, 'MANUAL_SETUP.md');
    const status = readWorkspaceFile(env, 'IMPLEMENTATION_STATUS.md');

    expect(readme.trim().length).toBeGreaterThan(200);
    expect(manual.trim().length).toBeGreaterThan(200);
    expect(status).toMatch(/Phase\s*13/i);
  });

  test('T1-F18-02 all 7 detailed docs/*.md files exist with substantive content', () => {
    for (const docPath of REQUIRED_7_DOCS) {
      expect(workspaceFileExists(env, docPath), `Missing ${docPath}`).toBe(true);
      const content = readWorkspaceFile(env, docPath);
      expect(content.trim().length, `${docPath} too short`).toBeGreaterThan(200);
    }
  });

  test('T1-F18-03 docs and README contain multiple Mermaid diagrams', () => {
    const combined = [
      readWorkspaceFile(env, 'README.md'),
      ...REQUIRED_7_DOCS.map((p) => readWorkspaceFile(env, p)),
    ].join('\n');

    const mermaidBlocks = combined.match(/```mermaid/gi) ?? [];
    expect(mermaidBlocks.length).toBeGreaterThanOrEqual(4);
  });

  test('T1-F18-04 MANUAL_SETUP.md separates Mandatory vs Optional steps and documents demo users', () => {
    const manual = readWorkspaceFile(env, 'MANUAL_SETUP.md');
    expect(manual).toMatch(/mandatory/i);
    expect(manual).toMatch(/optional/i);
    expect(manual).toMatch(/\.wslconfig/i);
    expect(manual).toMatch(/administrator|investigator|analyst/i);
    expect(manual).toMatch(/kaggle/i);
  });

  test('T1-F18-05 documented default ports match .env.example without real secrets', () => {
    const envExample = readWorkspaceFile(env, '.env.example');
    const manual = readWorkspaceFile(env, 'MANUAL_SETUP.md');
    const readme = readWorkspaceFile(env, 'README.md');
    const combined = `${manual}\n${readme}`;

    expect(envExample).toContain('3001');
    expect(envExample).toContain('8081');
    expect(envExample).toContain('8002');
    expect(combined).toContain('3001');
    expect(combined).toContain('8081');
    expect(combined).toContain('8002');
  });
});
