"use client";

import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import type { TransactionResponse } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  formatAmount,
  formatTimestamp,
  riskTone,
  statusLabel,
  statusTone,
} from "@/lib/transactions";

export function TransactionDrawer({
  transaction,
  onClose,
}: {
  transaction: TransactionResponse | null;
  onClose: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!transaction) return;
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [transaction, onClose]);

  if (!transaction) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <button
        type="button"
        aria-label="Close transaction details"
        className="absolute inset-0 bg-ink/30 backdrop-blur-[1px]"
        onClick={onClose}
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="transaction-drawer-title"
        className="relative flex h-full w-full max-w-md flex-col border-l border-line bg-surface shadow-lift"
      >
        <header className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <p className="text-eyebrow text-ink-muted">Transaction</p>
            <h2
              id="transaction-drawer-title"
              className="mt-1 font-mono text-sm font-semibold text-ink"
            >
              {transaction.id}
            </h2>
          </div>
          <Button
            ref={closeRef}
            variant="ghost"
            size="icon"
            aria-label="Close"
            onClick={onClose}
          >
            <X aria-hidden="true" />
          </Button>
        </header>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={statusTone(transaction.status)}>
              {statusLabel(transaction.status)}
            </Badge>
            <Badge tone="neutral">{transaction.txType}</Badge>
            <Badge tone="neutral">{transaction.channel}</Badge>
            {transaction.datasetSource ? (
              <Badge tone="violet">{transaction.datasetSource}</Badge>
            ) : null}
          </div>

          <div className="rounded-xl border border-line bg-surface-muted px-4 py-3">
            <p className="text-xs uppercase tracking-[0.14em] text-ink-muted">Amount</p>
            <p className="mt-1 text-2xl font-semibold tracking-tight text-ink">
              {formatAmount(transaction.amount, transaction.currency)}
            </p>
          </div>

          <dl className="grid gap-4">
            <div>
              <dt className="text-ink-muted">Sender</dt>
              <dd className="mt-1 break-all font-mono text-xs text-ink">
                {transaction.senderAccountNumber}
              </dd>
            </div>
            <div>
              <dt className="text-ink-muted">Receiver</dt>
              <dd className="mt-1 break-all font-mono text-xs text-ink">
                {transaction.receiverAccountNumber}
              </dd>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <dt className="text-ink-muted">Timestamp (UTC)</dt>
                <dd className="mt-1 text-ink">{formatTimestamp(transaction.txTimestamp)}</dd>
              </div>
              <div>
                <dt className="text-ink-muted">Risk score</dt>
                <dd className="mt-1">
                  <Badge tone={riskTone(transaction.riskScore)}>
                    {Number(transaction.riskScore).toFixed(0)}
                  </Badge>
                </dd>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <dt className="text-ink-muted">Flagged</dt>
                <dd className="mt-1 text-ink">{transaction.isFlagged ? "Yes" : "No"}</dd>
              </div>
              <div>
                <dt className="text-ink-muted">Synthetic</dt>
                <dd className="mt-1 text-ink">{transaction.isSynthetic ? "Yes" : "No"}</dd>
              </div>
            </div>
            <div>
              <dt className="text-ink-muted">Idempotency key</dt>
              <dd className="mt-1 break-all font-mono text-xs text-ink-soft">
                {transaction.idempotencyKey}
              </dd>
            </div>
            <div>
              <dt className="text-ink-muted">Description</dt>
              <dd className="mt-1 text-ink-soft">
                {transaction.description || "No description recorded."}
              </dd>
            </div>
          </dl>
        </div>
      </aside>
    </div>
  );
}
