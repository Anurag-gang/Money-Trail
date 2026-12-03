export const REQUIRED_10_DETECTION_RULE_CODES = [
  'unusual_velocity',
  'structuring_like',
  'circular_transfers',
  'rapid_fund_movement',
  'shared_destinations',
  'unusual_amounts',
  'dormant_activation',
  'sudden_behavior_change',
  'suspicious_clusters',
  'unusual_intermediary_activity',
] as const;

export const SYNTHETIC_SCENARIOS = [
  'normal',
  'money_mule_network',
  'circular_network',
  'rapid_layering',
  'structuring_like',
  'coordinated_cluster',
  'account_takeover',
] as const;

export const CSV_INJECTION_PAYLOADS = [
  '=CMD|"/C calc"!A0',
  '+1+1',
  '-2+3',
  '@SUM(1+1)',
  '\t=1+1',
  '\r=1+1',
  '  =1+1',
] as const;

export const CSV_INJECTION_PREFIX_REGEX = /^[\s\t\r]*[=+\-@]/;

export function makeUniqueRunId(prefix = 'e2e'): string {
  const ts = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${ts}-${rand}`;
}

export function isCsvCellNeutralized(
  cellValue: string,
  options?: { raw?: boolean },
): boolean {
  const value =
    options?.raw &&
    cellValue.startsWith('"') &&
    cellValue.endsWith('"') &&
    cellValue.length >= 2
      ? cellValue.slice(1, -1).replace(/""/g, '"')
      : cellValue;

  if (value === '') {
    return true;
  }
  if (value.startsWith("'")) {
    return true;
  }
  return !CSV_INJECTION_PREFIX_REGEX.test(value);
}

export function parseCsvRows(csvText: string): string[][] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;
  let rowHadQuotes = false;

  const normalized = csvText.replace(/\r\n/g, '\n');

  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized[i] ?? '';
    if (inQuotes) {
      if (ch === '"') {
        const next = normalized[i + 1];
        if (next === '"') {
          currentCell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        currentCell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
      rowHadQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentCell);
      currentCell = '';
    } else if (ch === '\n') {
      currentRow.push(currentCell);
      if (
        currentRow.length > 1 ||
        (currentRow[0] ?? '').length > 0 ||
        rowHadQuotes
      ) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentCell = '';
      rowHadQuotes = false;
    } else {
      currentCell += ch;
    }
  }

  if (currentCell.length > 0 || currentRow.length > 0 || rowHadQuotes) {
    currentRow.push(currentCell);
    rows.push(currentRow);
  }

  return rows;
}

export interface PaySimRowInput {
  step: number;
  type: 'PAYMENT' | 'TRANSFER' | 'CASH_OUT' | 'DEBIT' | 'CASH_IN';
  amount: number;
  nameOrig: string;
  oldbalanceOrg: number;
  newbalanceOrig: number;
  nameDest: string;
  oldbalanceDest: number;
  newbalanceDest: number;
  isFraud: 0 | 1;
  isFlaggedFraud: 0 | 1;
}

export function buildPaySimCsv(rows: readonly PaySimRowInput[]): string {
  const header =
    'step,type,amount,nameOrig,oldbalanceOrg,newbalanceOrig,nameDest,oldbalanceDest,newbalanceDest,isFraud,isFlaggedFraud';
  const lines = rows.map((r) =>
    [
      r.step,
      r.type,
      r.amount.toFixed(2),
      r.nameOrig,
      r.oldbalanceOrg.toFixed(2),
      r.newbalanceOrig.toFixed(2),
      r.nameDest,
      r.oldbalanceDest.toFixed(2),
      r.newbalanceDest.toFixed(2),
      r.isFraud,
      r.isFlaggedFraud,
    ].join(','),
  );
  return [header, ...lines].join('\n') + '\n';
}

export interface AmlSimHiSmallRowInput {
  timestamp: string;
  fromBank: string;
  fromAccount: string;
  toBank: string;
  toAccount: string;
  amountReceived: number;
  receivingCurrency: string;
  amountPaid: number;
  paymentCurrency: string;
  paymentFormat: string;
  isLaundering: 0 | 1;
}

/**
 * Generates IBM AMLSim HI-Small_Trans.csv format with the real-world duplicate
 * `Account` column header at indices 2 (sender) and 4 (receiver).
 */
export function buildAmlSimHiSmallCsv(
  rows: readonly AmlSimHiSmallRowInput[],
): string {
  const header =
    'Timestamp,From Bank,Account,To Bank,Account,Amount Received,Receiving Currency,Amount Paid,Payment Currency,Payment Format,Is Laundering';
  const lines = rows.map((r) =>
    [
      r.timestamp,
      r.fromBank,
      r.fromAccount,
      r.toBank,
      r.toAccount,
      r.amountReceived.toFixed(2),
      r.receivingCurrency,
      r.amountPaid.toFixed(2),
      r.paymentCurrency,
      r.paymentFormat,
      r.isLaundering,
    ].join(','),
  );
  return [header, ...lines].join('\n') + '\n';
}

export interface StandardTxCsvRow {
  senderAccount: string;
  receiverAccount: string;
  amount: number;
  currency?: string;
  timestamp?: string;
  description?: string;
  idempotencyKey?: string;
}

function escapeCsvCell(value: string): string {
  if (/[,"\n\r\t]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function buildStandardTransactionsCsv(
  rows: readonly StandardTxCsvRow[],
): string {
  const header =
    'senderAccount,receiverAccount,amount,currency,timestamp,description,idempotencyKey';
  const nowIso = new Date().toISOString();
  const lines = rows.map((r, idx) =>
    [
      escapeCsvCell(r.senderAccount),
      escapeCsvCell(r.receiverAccount),
      r.amount.toFixed(2),
      escapeCsvCell(r.currency ?? 'USD'),
      escapeCsvCell(r.timestamp ?? nowIso),
      escapeCsvCell(r.description ?? `Synthetic test transfer ${idx + 1}`),
      escapeCsvCell(r.idempotencyKey ?? makeUniqueRunId(`csv-${idx}`)),
    ].join(','),
  );
  return [header, ...lines].join('\n') + '\n';
}

export interface SyntheticTransactionSeedItem {
  idempotencyKey: string;
  senderAccountNumber: string;
  receiverAccountNumber: string;
  amount: number;
  currency: string;
  txTimestamp: string;
  description: string;
  isSynthetic: true;
  scenarioTag: string;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildDeterministicTxBatch(
  scenario: (typeof SYNTHETIC_SCENARIOS)[number],
  count: number,
  seed: number,
  runPrefix = 'BATCH',
): SyntheticTransactionSeedItem[] {
  const rng = mulberry32(seed);
  const baseTimeMs = Date.UTC(2026, 10, 1, 12, 0, 0);
  const items: SyntheticTransactionSeedItem[] = [];

  for (let i = 0; i < count; i += 1) {
    const senderIdx = (i % 6) + 1;
    const receiverIdx =
      scenario === 'circular_network'
        ? ((i + 1) % 3) + 1
        : ((i + 1) % 6) + 1;
    const rawAmount =
      scenario === 'structuring_like'
        ? 9500 + Math.round(rng() * 450)
        : 250 + Math.round(rng() * 4500);

    items.push({
      idempotencyKey: `${runPrefix}-${scenario}-${seed}-${i}`,
      senderAccountNumber: `${runPrefix}-ACCT-${String(senderIdx).padStart(3, '0')}`,
      receiverAccountNumber: `${runPrefix}-ACCT-${String(receiverIdx).padStart(3, '0')}`,
      amount: rawAmount,
      currency: 'USD',
      txTimestamp: new Date(baseTimeMs + i * 5000).toISOString(),
      description: `Synthetic ${scenario} transaction #${i + 1}`,
      isSynthetic: true,
      scenarioTag: scenario,
    });
  }

  return items;
}
