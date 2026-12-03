import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell";
import { TransactionsWorkspace } from "@/components/transactions/transactions-workspace";

export const metadata: Metadata = {
  title: "Transactions",
  description: "Search, filter, import and export the MONEY TRAIL transaction ledger.",
};

export default function TransactionsPage() {
  return (
    <AppShell>
      <TransactionsWorkspace />
    </AppShell>
  );
}
