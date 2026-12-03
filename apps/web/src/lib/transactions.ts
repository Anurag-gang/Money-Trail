import type { TransactionResponse } from "@/lib/api";

export type BadgeTone =
  | "neutral"
  | "accent"
  | "teal"
  | "amber"
  | "crimson"
  | "violet"
  | "success";

const STATUS_TONES: Record<string, BadgeTone> = {
  COMPLETED: "success",
  PENDING: "amber",
  FLAGGED: "crimson",
  BLOCKED: "crimson",
  FAILED: "crimson",
};

const STATUS_LABELS: Record<string, string> = {
  COMPLETED: "Completed",
  PENDING: "Pending",
  FLAGGED: "Flagged",
  BLOCKED: "Blocked",
  FAILED: "Failed",
};

export const STATUS_OPTIONS = ["COMPLETED", "PENDING", "FLAGGED", "BLOCKED", "FAILED"] as const;

export const TX_TYPE_OPTIONS = [
  "TRANSFER",
  "WIRE",
  "ACH",
  "CASH_OUT",
  "CASH_IN",
  "PAYMENT",
  "DEBIT",
] as const;

export const CHANNEL_OPTIONS = [
  "API",
  "WEB",
  "MOBILE",
  "WIRE",
  "CSV_IMPORT",
  "SIMULATION",
  "DATASET_IMPORT",
] as const;

export function statusTone(status: string): BadgeTone {
  return STATUS_TONES[status.toUpperCase()] ?? "neutral";
}

export function statusLabel(status: string): string {
  return STATUS_LABELS[status.toUpperCase()] ?? status;
}

export function formatAmount(amount: number | string, currency = "USD"): string {
  const value = typeof amount === "number" ? amount : Number(amount);
  if (!Number.isFinite(value)) {
    return `${amount} ${currency}`;
  }
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    return `${value.toFixed(2)} ${currency}`;
  }
}

export function formatTimestamp(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(date);
}

export function shortAccount(accountNumber: string): string {
  if (accountNumber.length <= 16) return accountNumber;
  return `${accountNumber.slice(0, 8)}…${accountNumber.slice(-4)}`;
}

export function riskTone(score: number | string): BadgeTone {
  const value = typeof score === "number" ? score : Number(score);
  if (!Number.isFinite(value)) return "neutral";
  if (value >= 75) return "crimson";
  if (value >= 40) return "amber";
  return "success";
}

export type SortState = { sort: string; direction: "asc" | "desc" };

export function nextSort(current: SortState, column: string): SortState {
  if (current.sort !== column) {
    return { sort: column, direction: "asc" };
  }
  return {
    sort: column,
    direction: current.direction === "asc" ? "desc" : "asc",
  };
}

export function ariaSort(
  current: SortState,
  column: string,
): "ascending" | "descending" | "none" {
  if (current.sort !== column) return "none";
  return current.direction === "asc" ? "ascending" : "descending";
}

export function describeImportResult(result: {
  imported: number;
  skipped: number;
  failed: number;
}): string {
  const parts = [
    `${result.imported} imported`,
    `${result.skipped} skipped`,
    `${result.failed} failed`,
  ];
  return parts.join(" · ");
}

export function flaggedLabel(tx: TransactionResponse): string {
  const flags: string[] = [];
  if (tx.isFlagged) flags.push("flagged");
  if (tx.isSynthetic) flags.push("synthetic");
  if (tx.datasetSource) flags.push(tx.datasetSource);
  return flags.join(" · ");
}
