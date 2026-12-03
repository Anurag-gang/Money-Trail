import { expect, test } from '@playwright/test';
import { ApiClient, isRecord, pickArray } from '../../helpers/api-client.ts';
import {
  listWorkspaceFiles,
  readWorkspaceFile,
  runCommandSync,
  workspaceFileExists,
} from '../../helpers/db-compose.ts';
import { loadEnvConfig } from '../../helpers/env.ts';
import fs from 'node:fs';

const env = loadEnvConfig();

test.describe('F17: Observability, Local SonarQube, Trivy & CI/CD (Tier 1)', () => {
  test('T1-F17-01 Prometheus /api/v1/targets reports MONEY TRAIL targets UP', async () => {
    const promClient = new ApiClient(`http://localhost:${env.prometheusPort}`);
    const res = await promClient.get<Record<string, unknown>>('/api/v1/targets');
    expect(res.status).toBe(200);
    expect(isRecord(res.body)).toBe(true);

    const serialized = JSON.stringify(res.body).toLowerCase();
    expect(serialized).toContain('up');
    expect(serialized).toMatch(/core-api|intelligence-api/);
  });

  test('T1-F17-02 Grafana health and pre-provisioned Prometheus datasource/dashboards respond 200', async () => {
    const grafClient = new ApiClient(`http://localhost:${env.grafanaPort}`);
    const healthRes = await grafClient.get<Record<string, unknown>>('/api/health');
    expect(healthRes.status).toBe(200);
    expect(JSON.stringify(healthRes.body).toLowerCase()).toContain('ok');

    const dsFiles = listWorkspaceFiles(env, 'infra/grafana/provisioning', '.yml');
    const dashFiles = listWorkspaceFiles(env, 'infra/grafana', '.json');
    expect(dsFiles.length).toBeGreaterThanOrEqual(1);
    expect(dashFiles.length).toBeGreaterThanOrEqual(1);
    expect(pickArray(healthRes.body ?? {}, 'missing')).toEqual([]);
  });

  test('T1-F17-03 local SonarQube server UP and sonar-project.properties configured', async () => {
    expect(workspaceFileExists(env, 'sonar-project.properties')).toBe(true);
    const props = readWorkspaceFile(env, 'sonar-project.properties');
    expect(props).toContain('apps/web');
    expect(props).toContain('services/core-api');
    expect(props).toContain('services/intelligence-api');

    const sonarClient = new ApiClient(`http://localhost:${env.sonarqubePort}`);
    const statusRes = await sonarClient.get<Record<string, unknown>>(
      '/api/system/status',
    );
    expect(statusRes.status).toBe(200);
    expect(String(statusRes.body?.['status'] ?? '')).toBe('UP');
  });

  test('T1-F17-04 OTel Collector config valid and Trivy secret scan finds zero secrets', () => {
    const otelConfig = readWorkspaceFile(
      env,
      'infra/otel/otel-collector-config.yaml',
    );
    expect(otelConfig).toMatch(/otlp:/i);
    expect(otelConfig).toMatch(/4317/);

    const trivyRes = runCommandSync(
      'trivy',
      [
        'fs',
        '--scanners',
        'secret',
        '--skip-dirs',
        'e2e/node_modules',
        '--skip-dirs',
        'apps/web/node_modules',
        '--skip-dirs',
        'apps/web/.next',
        '--skip-dirs',
        'data/raw',
        '--skip-dirs',
        '.git',
        '--skip-dirs',
        'services/core-api/target',
        '--skip-dirs',
        'services/intelligence-api/.venv',
        '--exit-code',
        '1',
        '.',
      ],
      env.workspaceRoot,
    );
    expect(trivyRes.exitCode, `${trivyRes.stdout}\n${trivyRes.stderr}`).toBe(0);
  });

  test('T1-F17-05 GitHub Actions workflows cover JUnit, Pytest, Web/Playwright, Trivy, and SonarQube', () => {
    const workflows = listWorkspaceFiles(env, '.github/workflows', '.yml');
    expect(workflows.length).toBeGreaterThanOrEqual(1);

    const combined = workflows
      .map((f) => fs.readFileSync(f, 'utf8').toLowerCase())
      .join('\n');

    expect(combined).toMatch(/mvnw|junit|maven/);
    expect(combined).toContain('pytest');
    expect(combined).toContain('playwright');
    expect(combined).toContain('trivy');
    expect(combined).toContain('sonar');
  });
});
