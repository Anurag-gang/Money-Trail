import { expect, test } from '@playwright/test';
import { ApiClient, isRecord, pickArray } from '../../helpers/api-client.ts';
import {
  listWorkspaceFiles,
  readWorkspaceFile,
  scanForPotentialSecrets,
} from '../../helpers/db-compose.ts';
import { loadEnvConfig } from '../../helpers/env.ts';
import fs from 'node:fs';

const env = loadEnvConfig();

test.describe('F17: Observability, SonarQube, Trivy & CI/CD Edge Cases (Tier 2)', () => {
  test('T2-F17-01 Prometheus query up == 0 reports zero down MONEY TRAIL targets', async () => {
    const prom = new ApiClient(`http://localhost:${env.prometheusPort}`);
    const res = await prom.get<{ data?: { result?: unknown[] } }>(
      '/api/v1/query',
      { query: { query: 'up == 0' } },
    );
    expect(res.status).toBe(200);
    expect(isRecord(res.body)).toBe(true);
    const downTargets = pickArray(
      (res.body?.data ?? {}) as Record<string, unknown>,
      'result',
    );
    expect(downTargets).toEqual([]);
  });

  test('T2-F17-02 Grafana datasource provisioning wires Prometheus URL cleanly', () => {
    const dsFiles = listWorkspaceFiles(env, 'infra/grafana/provisioning', '.yml');
    expect(dsFiles.length).toBeGreaterThanOrEqual(1);
    const combined = dsFiles.map((f) => fs.readFileSync(f, 'utf8')).join('\n');
    expect(combined.toLowerCase()).toContain('prometheus');
    expect(combined).toContain('9090');
  });

  test('T2-F17-03 zero hardcoded tokens or secrets in CI workflows, Sonar properties, or infra/', () => {
    const files = [
      ...listWorkspaceFiles(env, '.github/workflows', '.yml'),
      ...listWorkspaceFiles(env, 'infra'),
    ];
    const contents = [
      readWorkspaceFile(env, 'sonar-project.properties'),
      ...files.map((f) => fs.readFileSync(f, 'utf8')),
    ].join('\n');

    expect(scanForPotentialSecrets(contents)).toEqual([]);
  });

  test('T2-F17-04 Trivy CI workflow fails on CRITICAL vulnerabilities without paid SaaS keys', () => {
    const workflows = listWorkspaceFiles(env, '.github/workflows', '.yml');
    const combined = workflows
      .map((f) => fs.readFileSync(f, 'utf8'))
      .join('\n');
    expect(combined.toLowerCase()).toContain('trivy');
    expect(combined).toMatch(/exit-code:\s*['"]?1|CRITICAL/);
  });

  test('T2-F17-05 OpenTelemetry Collector HTTP endpoint accepts OTLP payloads', async () => {
    const otel = new ApiClient(`http://localhost:${env.otelHttpPort}`);
    const res = await otel.post('/v1/traces', {
      resourceSpans: [
        {
          resource: {
            attributes: [
              {
                key: 'service.name',
                value: { stringValue: 'moneytrail-e2e-probe' },
              },
            ],
          },
          scopeSpans: [],
        },
      ],
    });
    expect([200, 202]).toContain(res.status);
  });
});
