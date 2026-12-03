import { describe, expect, it } from "vitest";
import type { TransactionResponse } from "@/lib/api";
import {
  ariaSort,
  describeImportResult,
  flaggedLabel,
  formatAmount,
  formatTimestamp,
  nextSort,
  riskTone,
  shortAccount,
  statusLabel,
  statusTone,
} from "@/lib/transactions";

const baseTransaction: TransactionResponse = {
  id: "tx-1",
  idempotencyKey: "idem-1",
  senderAccountId: "acc-1",
  senderAccountNumber: "SYNTH-ACC-001",
  receiverAccountId: "acc-2",
  receiverAccountNumber: "SYNTH-ACC-002",
  amount: 1250.5,
  currency: "USD",
  txType: "TRANSFER",
  channel: "SIMULATION",
  status: "COMPLETED",
  txTimestamp: "2026-01-01T12:30:00Z",
  riskScore: 12,
  isFlagged: false,
  isSynthetic: true,
  datasetSource: null,
  scenarioId: null,
  description: null,
  createdAt: "2026-01-01T12:30:01Z",
};

describe("transaction formatting helpers", () => {
  it("maps known statuses to tones and labels", () => {
    expect(statusTone("COMPLETED")).toBe("success");
    expect(statusTone("flagged")).toBe("crimson");
    expect(statusTone("PENDING")).toBe("amber");
    expect(statusTone("MYSTERY")).toBe("neutral");
    expect(statusLabel("FLAGGED")).toBe("Flagged");
    expect(statusLabel("MYSTERY")).toBe("MYSTERY");
  });

  it("formats currency amounts and falls back on bad input", () => {
    expect(formatAmount(1250.5, "USD")).toBe("$1,250.50");
    expect(formatAmount("42", "EUR")).toContain("42.00");
    expect(formatAmount("not-a-number", "USD")).toBe("not-a-number USD");
  });

  it("formats timestamps in UTC and preserves unparseable values", () => {
    expect(formatTimestamp("2026-01-01T12:30:00Z")).toContain("Jan 1, 2026");
    expect(formatTimestamp("not-a-date")).toBe("not-a-date");
    expect(formatTimestamp(null)).toBe("—");
  });

  it("shortens only long account numbers", () => {
    expect(shortAccount("SYNTH-ACC-001")).toBe("SYNTH-ACC-001");
    expect(shortAccount("ACCT-12345678901234567890")).toBe("ACCT-123…7890");
  });

  it("scores risk into discrete tones", () => {
    expect(riskTone(90)).toBe("crimson");
    expect(riskTone("75")).toBe("crimson");
    expect(riskTone(40)).toBe("amber");
    expect(riskTone(39)).toBe("success");
    expect(riskTone("nope")).toBe("neutral");
  });
});

describe("sort helpers", () => {
  it("starts a new column ascending and toggles direction afterwards", () => {
    const initial = { sort: "txTimestamp", direction: "desc" as const };
    const next = nextSort(initial, "amount");
    expect(next).toEqual({ sort: "amount", direction: "asc" });

    const toggled = nextSort(next, "amount");
    expect(toggled).toEqual({ sort: "amount", direction: "desc" });

    const restored = nextSort(toggled, "amount");
    expect(restored).toEqual({ sort: "amount", direction: "asc" });
  });

  it("reports aria-sort for active and inactive columns", () => {
    const sort = { sort: "riskScore", direction: "desc" as const };
    expect(ariaSort(sort, "riskScore")).toBe("descending");
    expect(ariaSort(sort, "amount")).toBe("none");
  });
});

describe("import and flag descriptions", () => {
  it("summarises import results", () => {
    expect(describeImportResult({ imported: 12, skipped: 2, failed: 1 })).toBe(
      "12 imported · 2 skipped · 1 failed",
    );
  });

  it("describes transaction provenance flags", () => {
    expect(flaggedLabel(baseTransaction)).toBe("synthetic");
    expect(
      flaggedLabel({
        ...baseTransaction,
        isFlagged: true,
        datasetSource: "PAYSIM",
      }),
    ).toBe("flagged · synthetic · PAYSIM");
    expect(flaggedLabel({ ...baseTransaction, isSynthetic: false })).toBe("");
  });
});
