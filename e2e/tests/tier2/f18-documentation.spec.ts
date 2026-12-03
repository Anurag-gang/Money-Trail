import { expect, test } from '@playwright/test';
import {
  findBrokenMarkdownLinks,
  listWorkspaceFiles,
  readWorkspaceFile,
  workspaceFileExists,
} from '../../helpers/db-compose.ts';
import { loadEnvConfig } from '../../helpers/env.ts';
import fs from 'node:fs';

const env = loadEnvConfig();

test.describe('F18: Documentation Suite Edge Cases (Tier 2)', () => {
  test('T2-F18-01 zero broken relative local links in README, MANUAL_SETUP, and docs/*.md', () => {
    const brokenLinks = findBrokenMarkdownLinks(env);
    expect(brokenLinks).toEqual([]);
  });

  test('T2-F18-02 zero TODO, TBD, or FIXME placeholders in documentation files', () => {
    const docs = [
      readWorkspaceFile(env, 'README.md'),
      readWorkspaceFile(env, 'MANUAL_SETUP.md'),
      readWorkspaceFile(env, 'IMPLEMENTATION_STATUS.md'),
      ...listWorkspaceFiles(env, 'docs', '.md').map((f) =>
        fs.readFileSync(f, 'utf8'),
      ),
    ].join('\n');

    expect(docs).not.toMatch(/\b(TODO|TBD|FIXME)\b/);
  });

  test('T2-F18-03 all Mermaid diagram fences are balanced with valid diagram types', () => {
    const files = [
      readWorkspaceFile(env, 'README.md'),
      ...listWorkspaceFiles(env, 'docs', '.md').map((f) =>
        fs.readFileSync(f, 'utf8'),
      ),
    ];

    let totalMermaid = 0;
    for (const text of files) {
      const blocks = text.matchAll(/```mermaid\s*\r?\n([\s\S]*?)```/gi);
      for (const b of blocks) {
        totalMermaid += 1;
        const body = (b[1] ?? '').trim();
        expect(body).toMatch(
          /^(flowchart|graph|sequenceDiagram|erDiagram|classDiagram|stateDiagram|C4Context)/,
        );
      }
    }
    expect(totalMermaid).toBeGreaterThanOrEqual(4);
  });

  test('T2-F18-04 README and DETECTION_METHODOLOGY carry non-criminal-conduct disclaimer', () => {
    const readme = readWorkspaceFile(env, 'README.md');
    const meth = readWorkspaceFile(env, 'docs/DETECTION_METHODOLOGY.md');
    const combined = `${readme}\n${meth}`;

    expect(combined).toMatch(/synthetic/i);
    expect(combined).toMatch(/do(es)? not establish.*criminal conduct/i);
  });

  test('T2-F18-05 MANUAL_SETUP.md clearly labels seeded demo credentials as local dev only', () => {
    expect(workspaceFileExists(env, 'MANUAL_SETUP.md')).toBe(true);
    const manual = readWorkspaceFile(env, 'MANUAL_SETUP.md');
    expect(manual).toMatch(/demo|local|development/i);
    expect(manual).not.toMatch(/production.*secret/i);
  });
});
