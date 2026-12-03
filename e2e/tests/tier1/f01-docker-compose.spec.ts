import { expect, test } from '@playwright/test';
import { ApiClient, isRecord } from '../../helpers/api-client.ts';
import {
  readWorkspaceFile,
  runCompose,
  runVerifyStackScript,
} from '../../helpers/db-compose.ts';
import { loadEnvConfig } from '../../helpers/env.ts';

const env = loadEnvConfig();

test.describe('F01: Multi-stage Dockerfiles & Compose Default Stack (Tier 1)', () => {
  test('T1-F01-01 multi-stage Dockerfiles and .env.example ports', () => {
    const webDockerfile = readWorkspaceFile(env, 'apps/web/Dockerfile');
    const coreDockerfile = readWorkspaceFile(
      env,
      'services/core-api/Dockerfile',
    );
    const intelDockerfile = readWorkspaceFile(
      env,
      'services/intelligence-api/Dockerfile',
    );
    const envExample = readWorkspaceFile(env, '.env.example');

    expect(webDockerfile).toMatch(/FROM\s+.*node:22/i);
    expect(webDockerfile.match(/^FROM\s+/gim)?.length ?? 0).toBeGreaterThanOrEqual(
      2,
    );
    expect(coreDockerfile).toMatch(/FROM\s+.*temurin:21/i);
    expect(
      coreDockerfile.match(/^FROM\s+/gim)?.length ?? 0,
    ).toBeGreaterThanOrEqual(2);
    expect(intelDockerfile).toMatch(/FROM\s+.*python:3\.12/i);
    expect(
      intelDockerfile.match(/^FROM\s+/gim)?.length ?? 0,
    ).toBeGreaterThanOrEqual(2);

    expect(envExample).toContain('WEB_PORT=3001');
    expect(envExample).toContain('CORE_API_PORT=8081');
    expect(envExample).toContain('INTELLIGENCE_API_PORT=8002');
    expect(envExample).toContain('COMPOSE_PROFILES=core,intelligence,observability,ai');
  });

  test('T1-F01-02 compose config includes default services, healthchecks, and volumes', () => {
    const result = runCompose(env, ['config']);
    expect(result.exitCode, result.stderr).toBe(0);

    const requiredServices = [
      'web:',
      'core-api:',
      'intelligence-api:',
      'postgres:',
      'redis:',
      'kafka:',
      'neo4j:',
      'ollama:',
      'prometheus:',
      'grafana:',
      'sonarqube:',
    ];
    for (const svc of requiredServices) {
      expect(result.stdout).toContain(svc);
    }
    expect(result.stdout).toContain('healthcheck:');
    expect(result.stdout).toContain('volumes:');
  });

  test('T1-F01-03 core-api and intelligence-api health endpoints return UP/ok', async () => {
    const coreClient = new ApiClient(env.apiUrl);
    const intelClient = new ApiClient(env.intelligenceApiUrl);

    const [coreRes, intelRes] = await Promise.all([
      coreClient.get<Record<string, unknown>>('/api/v1/health'),
      intelClient.get<Record<string, unknown>>('/health'),
    ]);

    expect(coreRes.status).toBe(200);
    expect(isRecord(coreRes.body)).toBe(true);
    expect(JSON.stringify(coreRes.body).toUpperCase()).toMatch(/UP|OK|HEALTHY/);

    expect(intelRes.status).toBe(200);
    expect(isRecord(intelRes.body)).toBe(true);
    expect(JSON.stringify(intelRes.body).toUpperCase()).toMatch(/UP|OK|HEALTHY/);
  });

  test('T1-F01-04 default active Neo4j HTTP and Ollama model endpoints respond 200', async () => {
    const neo4jClient = new ApiClient(`http://localhost:${env.neo4jHttpPort}`);
    const ollamaClient = new ApiClient(`http://localhost:${env.ollamaPort}`);

    const [neoRes, ollamaRes] = await Promise.all([
      neo4jClient.get<Record<string, unknown>>('/'),
      ollamaClient.get<{ models?: unknown[] }>('/api/tags'),
    ]);

    expect(neoRes.status).toBe(200);
    expect(isRecord(neoRes.body)).toBe(true);
    expect(ollamaRes.status).toBe(200);
    expect(Array.isArray(ollamaRes.body?.models)).toBe(true);
  });

  test('T1-F01-05 startup verification script runs cleanly', () => {
    const res = runVerifyStackScript(env);
    expect(res.exitCode, `${res.stdout}\n${res.stderr}`).toBe(0);
  });
});
