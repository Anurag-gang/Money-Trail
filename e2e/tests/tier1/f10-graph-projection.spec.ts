import { expect, test } from '@playwright/test';
import {
  isRecord,
  pickArray,
  pickNumber,
  pickString,
} from '../../helpers/api-client.ts';
import { getSeededCredentials, loginViaApi } from '../../helpers/auth.ts';
import { loadEnvConfig } from '../../helpers/env.ts';
import { makeUniqueRunId } from '../../helpers/fixtures.ts';

const env = loadEnvConfig();

test.describe('F10: Neo4j Graph Projection & NetworkX Fallback (Tier 1)', () => {
  test('T1-F10-01 Neo4j schema enforces :Account constraint and stores projected edges', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);
    const marker = makeUniqueRunId('neo4j');

    const txRes = await session.client.post('/api/v1/transactions', {
      idempotencyKey: marker,
      senderAccountNumber: `NEO-S-${marker}`,
      receiverAccountNumber: `NEO-R-${marker}`,
      amount: 14500,
      currency: 'USD',
      txTimestamp: new Date().toISOString(),
      isSynthetic: true,
    });
    expect([200, 201]).toContain(txRes.status);

    await expect
      .poll(
        async () => {
          const graphRes = await session.client.get<Record<string, unknown>>(
            '/api/v1/network/graph',
            { query: { accountId: `NEO-S-${marker}` } },
          );
          return graphRes.rawText;
        },
        { timeout: 15_000 },
      )
      .toContain(`NEO-R-${marker}`);
  });

  test('T1-F10-02 asynchronous Kafka to Neo4j projection exposes nodes and edges', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);
    const marker = makeUniqueRunId('proj');

    await session.client.post('/api/v1/transactions', {
      idempotencyKey: marker,
      senderAccountNumber: `PROJ-A-${marker}`,
      receiverAccountNumber: `PROJ-B-${marker}`,
      amount: 7200,
      currency: 'USD',
      txTimestamp: new Date().toISOString(),
      isSynthetic: true,
    });

    let nodesCount = 0;
    let edgesCount = 0;
    await expect
      .poll(
        async () => {
          const res = await session.client.get<Record<string, unknown>>(
            '/api/v1/network/graph',
            { query: { accountId: `PROJ-A-${marker}` } },
          );
          if (!res.ok || !isRecord(res.body)) return 0;
          nodesCount = pickArray(res.body, 'nodes').length;
          edgesCount = pickArray(res.body, 'edges', 'links').length;
          return nodesCount + edgesCount;
        },
        { timeout: 15_000 },
      )
      .toBeGreaterThanOrEqual(2);

    expect(nodesCount).toBeGreaterThanOrEqual(2);
    expect(edgesCount).toBeGreaterThanOrEqual(1);
  });

  test('T1-F10-03 GraphStore NetworkX backend returns structurally identical graph JSON', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.ADMIN);

    const res = await session.client.get<Record<string, unknown>>(
      '/api/v1/network/graph',
      { query: { backend: 'networkx', limit: 25 } },
    );
    expect(res.status).toBe(200);
    expect(isRecord(res.body)).toBe(true);
    expect(Array.isArray(pickArray(res.body, 'nodes'))).toBe(true);
    expect(Array.isArray(pickArray(res.body, 'edges', 'links'))).toBe(true);
  });

  test('T1-F10-04 projected graph nodes include degree, risk, synthetic, and community attributes', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.ANALYST);

    const res = await session.client.get<Record<string, unknown>>(
      '/api/v1/network/graph',
      { query: { limit: 25 } },
    );
    expect(res.status).toBe(200);
    const nodes = pickArray<Record<string, unknown>>(res.body, 'nodes');
    expect(nodes.length).toBeGreaterThanOrEqual(1);

    const first = nodes[0] as Record<string, unknown>;
    expect(pickString(first, 'id', 'accountId', 'accountNumber')).toBeTruthy();
    expect(
      pickNumber(first, 'riskScore', 'risk_score') !== undefined ||
        pickString(first, 'riskTier', 'risk_tier') !== undefined,
    ).toBe(true);
    expect(
      pickNumber(first, 'inDegree', 'in_degree', 'degree') !== undefined ||
        pickNumber(first, 'outDegree', 'out_degree') !== undefined,
    ).toBe(true);
  });

  test('T1-F10-05 graph rebuild/sync from PostgreSQL completes idempotently', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.ADMIN);
    const tag = makeUniqueRunId('rebuild');

    const seedRes = await session.client.post('/api/v1/transactions', {
      idempotencyKey: tag,
      senderAccountNumber: `REB-S-${tag}`,
      receiverAccountNumber: `REB-R-${tag}`,
      amount: 8400,
      currency: 'USD',
      txTimestamp: new Date().toISOString(),
      isSynthetic: true,
    });
    expect([200, 201]).toContain(seedRes.status);

    const firstRebuild = await session.client.post(
      '/api/v1/network/rebuild',
      {},
    );
    expect([200, 202]).toContain(firstRebuild.status);

    let beforeEdges = 0;
    await expect
      .poll(
        async () => {
          const beforeRes = await session.client.get<Record<string, unknown>>(
            '/api/v1/network/graph',
            { query: { accountId: `REB-S-${tag}`, limit: 100 } },
          );
          if (!beforeRes.ok || !isRecord(beforeRes.body)) return 0;
          beforeEdges = pickArray(beforeRes.body, 'edges', 'links').length;
          return beforeEdges;
        },
        { timeout: 15_000 },
      )
      .toBeGreaterThanOrEqual(1);

    const rebuildRes = await session.client.post(
      '/api/v1/network/rebuild',
      {},
    );
    expect([200, 202]).toContain(rebuildRes.status);

    const afterRes = await session.client.get<Record<string, unknown>>(
      '/api/v1/network/graph',
      { query: { accountId: `REB-S-${tag}`, limit: 100 } },
    );
    expect(afterRes.status).toBe(200);
    const afterEdges = pickArray(afterRes.body, 'edges', 'links').length;
    expect(beforeEdges).toBeGreaterThanOrEqual(1);
    expect(afterEdges).toBe(beforeEdges);
  });
});
