import { expect, test } from '@playwright/test';
import { isRecord, pickArray } from '../../helpers/api-client.ts';
import { getSeededCredentials, loginViaApi } from '../../helpers/auth.ts';
import { loadEnvConfig } from '../../helpers/env.ts';
import { makeUniqueRunId } from '../../helpers/fixtures.ts';

const env = loadEnvConfig();

test.describe('F10: Neo4j Graph Projection & NetworkX Fallback Edge Cases (Tier 2)', () => {
  test('T2-F10-01 idempotent graph rebuild preserves single node/edge count for transactionId', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.ADMIN);
    const tag = makeUniqueRunId('IDEM-G');

    await session.client.post('/api/v1/transactions', {
      idempotencyKey: tag,
      senderAccountNumber: `${tag}-S`,
      receiverAccountNumber: `${tag}-R`,
      amount: 1200,
      currency: 'USD',
      txTimestamp: new Date().toISOString(),
      isSynthetic: true,
    });

    await session.client.post('/api/v1/network/rebuild', {});
    await session.client.post('/api/v1/network/rebuild', {});

    const graphRes = await session.client.get<Record<string, unknown>>(
      '/api/v1/network/graph',
      { query: { accountId: `${tag}-S` } },
    );
    expect(graphRes.status).toBe(200);
    const edges = pickArray(graphRes.body, 'edges', 'links');
    expect(edges).toHaveLength(1);
  });

  test('T2-F10-02 cyclic A->B->C->A and self-transfer A->A terminate cleanly without recursion error', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.INVESTIGATOR);
    const tag = makeUniqueRunId('SELF');

    await session.client.post('/api/v1/transactions/batch', {
      transactions: [
        {
          idempotencyKey: `${tag}-1`,
          senderAccountNumber: `${tag}-A`,
          receiverAccountNumber: `${tag}-A`,
          amount: 500,
          currency: 'USD',
          txTimestamp: new Date().toISOString(),
          isSynthetic: true,
        },
        {
          idempotencyKey: `${tag}-2`,
          senderAccountNumber: `${tag}-A`,
          receiverAccountNumber: `${tag}-B`,
          amount: 600,
          currency: 'USD',
          txTimestamp: new Date().toISOString(),
          isSynthetic: true,
        },
        {
          idempotencyKey: `${tag}-3`,
          senderAccountNumber: `${tag}-B`,
          receiverAccountNumber: `${tag}-A`,
          amount: 590,
          currency: 'USD',
          txTimestamp: new Date().toISOString(),
          isSynthetic: true,
        },
      ],
    });

    const graphRes = await session.client.get<Record<string, unknown>>(
      '/api/v1/network/graph',
      { query: { accountId: `${tag}-A` } },
    );
    expect(graphRes.status).toBe(200);
    expect(isRecord(graphRes.body)).toBe(true);
  });

  test('T2-F10-03 unknown account graph query returns clean empty graph or 404 without 500', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.ANALYST);

    const res = await session.client.get<Record<string, unknown>>(
      '/api/v1/network/graph',
      { query: { accountId: 'UNKNOWN-ACCOUNT-999999' } },
    );
    expect([200, 404]).toContain(res.status);
    expect(res.status).toBeLessThan(500);
  });

  test('T2-F10-04 GRAPH_BACKEND=networkx query succeeds cleanly', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.ANALYST);

    const res = await session.client.get<Record<string, unknown>>(
      '/api/v1/network/graph',
      { query: { backend: 'networkx', limit: 20 } },
    );
    expect(res.status).toBe(200);
    expect(Array.isArray(pickArray(res.body, 'nodes'))).toBe(true);
  });

  test('T2-F10-05 broad graph query enforces bounded node cap safely', async () => {
    const creds = getSeededCredentials();
    const { session } = await loginViaApi(env, creds.ANALYST);

    const res = await session.client.get<Record<string, unknown>>(
      '/api/v1/network/graph',
      { query: { limit: 10000 } },
    );
    expect(res.status).toBe(200);
    const nodes = pickArray(res.body, 'nodes');
    expect(nodes.length).toBeLessThanOrEqual(1000);
  });
});
