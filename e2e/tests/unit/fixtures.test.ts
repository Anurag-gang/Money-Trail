import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildAmlSimHiSmallCsv,
  buildDeterministicTxBatch,
  buildPaySimCsv,
  CSV_INJECTION_PAYLOADS,
  isCsvCellNeutralized,
  parseCsvRows,
} from '../../helpers/fixtures.ts';

describe('fixtures helper', () => {
  it('flags raw CSV injection payloads and accepts apostrophe-neutralized cells', () => {
    for (const payload of CSV_INJECTION_PAYLOADS) {
      assert.equal(
        isCsvCellNeutralized(payload),
        false,
        `Expected raw payload to be flagged unsafe: ${JSON.stringify(payload)}`,
      );
      assert.equal(
        isCsvCellNeutralized(`'${payload}`),
        true,
        `Expected apostrophe-prefixed payload to pass neutralization check`,
      );
    }
    assert.equal(isCsvCellNeutralized('Normal merchant memo'), true);
    assert.equal(isCsvCellNeutralized(''), true);
  });

  it('builds valid PaySim CSV with 11 standard columns', () => {
    const csv = buildPaySimCsv([
      {
        step: 1,
        type: 'TRANSFER',
        amount: 12500.5,
        nameOrig: 'C1001',
        oldbalanceOrg: 25000,
        newbalanceOrig: 12499.5,
        nameDest: 'C2002',
        oldbalanceDest: 0,
        newbalanceDest: 12500.5,
        isFraud: 1,
        isFlaggedFraud: 0,
      },
    ]);
    const rows = parseCsvRows(csv);
    assert.equal(rows.length, 2);
    assert.equal(rows[0]?.length, 11);
    assert.equal(rows[1]?.[3], 'C1001');
    assert.equal(rows[1]?.[6], 'C2002');
  });

  it('builds IBM AMLSim HI-Small_Trans.csv with duplicate Account headers at indices 2 and 4', () => {
    const csv = buildAmlSimHiSmallCsv([
      {
        timestamp: '2026/11/01 10:00',
        fromBank: '010',
        fromAccount: 'ACC-SRC-1',
        toBank: '020',
        toAccount: 'ACC-DST-2',
        amountReceived: 5000,
        receivingCurrency: 'US Dollar',
        amountPaid: 5000,
        paymentCurrency: 'US Dollar',
        paymentFormat: 'Wire',
        isLaundering: 1,
      },
    ]);
    const rows = parseCsvRows(csv);
    assert.equal(rows.length, 2);
    assert.equal(rows[0]?.[2], 'Account');
    assert.equal(rows[0]?.[4], 'Account');
    assert.equal(rows[1]?.[2], 'ACC-SRC-1');
    assert.equal(rows[1]?.[4], 'ACC-DST-2');
    assert.notEqual(rows[1]?.[2], rows[1]?.[4]);
  });

  it('generates identical deterministic batches for matching seeds', () => {
    const first = buildDeterministicTxBatch('structuring_like', 10, 42, 'SEED');
    const second = buildDeterministicTxBatch('structuring_like', 10, 42, 'SEED');
    const third = buildDeterministicTxBatch('structuring_like', 10, 99, 'SEED');

    assert.deepEqual(first, second);
    assert.notDeepEqual(first, third);
    assert.equal(first[0]?.isSynthetic, true);
  });

  it('distinguishes already-decoded CSV cells from raw wire-quoted cells in isCsvCellNeutralized', () => {
    assert.equal(isCsvCellNeutralized('"=CMD|calc"'), true);
    assert.equal(isCsvCellNeutralized('"=CMD|calc"', { raw: true }), false);
    assert.equal(isCsvCellNeutralized('"\'=CMD|calc"', { raw: true }), true);
  });

  it('preserves all-empty multi-column rows and quoted empty rows in parseCsvRows', () => {
    const rows = parseCsvRows('a,b,c\n,,\n1,2,3\n');
    assert.equal(rows.length, 3);
    assert.deepEqual(rows[1], ['', '', '']);
    assert.deepEqual(rows[2], ['1', '2', '3']);

    const quotedEmpty = parseCsvRows('col\n""\nval\n');
    assert.equal(quotedEmpty.length, 3);
    assert.deepEqual(quotedEmpty[1], ['']);
  });
});
