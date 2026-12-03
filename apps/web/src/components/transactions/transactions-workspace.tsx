"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Download,
  FileUp,
  Filter,
  RefreshCw,
  Search,
  Upload,
} from "lucide-react";
import {
  describeApiError,
  exportTransactions,
  importDataset,
  importTransactions,
  listTransactions,
  type PageResponse,
  type TransactionFilters,
  type TransactionImportResult,
  type TransactionResponse,
  startSimulation,
} from "@/lib/api";
import { clearSession, isSessionExpired, loadSession } from "@/lib/session";
import {
  CHANNEL_OPTIONS,
  STATUS_OPTIONS,
  TX_TYPE_OPTIONS,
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
  type SortState,
} from "@/lib/transactions";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TransactionDrawer } from "@/components/transactions/transaction-drawer";

const subscribeToNothing = () => () => {};
const PAGE_SIZE = 25;
const SEARCH_DEBOUNCE_MS = 350;

type FilterForm = {
  search: string;
  status: string;
  txType: string;
  channel: string;
  flagged: "" | "true" | "false";
  synthetic: "" | "true" | "false";
};

const EMPTY_FILTERS: FilterForm = {
  search: "",
  status: "",
  txType: "",
  channel: "",
  flagged: "",
  synthetic: "",
};

type LedgerState = {
  key: string;
  data?: PageResponse<TransactionResponse>;
  error?: string;
};

export function TransactionsWorkspace() {
  const router = useRouter();
  const mounted = useSyncExternalStore(
    subscribeToNothing,
    () => true,
    () => false,
  );
  const [session] = useState(loadSession);
  const expired = session ? isSessionExpired(session) : true;
  const authenticated = mounted && Boolean(session) && !expired;
  const token = session?.accessToken ?? "";

  const [form, setForm] = useState<FilterForm>(EMPTY_FILTERS);
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(0);
  const [sort, setSort] = useState<SortState>({ sort: "txTimestamp", direction: "desc" });
  const [reloadKey, setReloadKey] = useState(0);

  const [ledger, setLedger] = useState<LedgerState | null>(null);
  const [selected, setSelected] = useState<TransactionResponse | null>(null);
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<TransactionImportResult | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [simulationMessage, setSimulationMessage] = useState<string>("");
  const [datasetFormat, setDatasetFormat] = useState<"PAYSIM" | "AMLSIM">("PAYSIM");

  const csvInputRef = useRef<HTMLInputElement>(null);
  const datasetInputRef = useRef<HTMLInputElement>(null);
  const alertsInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!mounted) return;
    if (!session || isSessionExpired(session)) {
      clearSession();
      router.replace("/login");
    }
  }, [mounted, session, router]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(form.search.trim());
      setPage(0);
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [form.search]);

  const filters = useMemo<TransactionFilters>(
    () => ({
      search: debouncedSearch || undefined,
      status: form.status || undefined,
      txType: form.txType || undefined,
      channel: form.channel || undefined,
      flagged: form.flagged === "" ? undefined : form.flagged === "true",
      synthetic: form.synthetic === "" ? undefined : form.synthetic === "true",
      page,
      size: PAGE_SIZE,
      sort: sort.sort,
      direction: sort.direction,
    }),
    [debouncedSearch, form.status, form.txType, form.channel, form.flagged, form.synthetic, page, sort],
  );

  const requestKey = useMemo(
    () => `${reloadKey}:${JSON.stringify(filters)}`,
    [filters, reloadKey],
  );
  const isCurrent = ledger?.key === requestKey;
  const data = isCurrent ? (ledger?.data ?? null) : null;
  const error = isCurrent ? (ledger?.error ?? null) : null;
  const loading = authenticated && !isCurrent;

  useEffect(() => {
    if (!authenticated || !token) return;
    const controller = new AbortController();

    listTransactions(filters, token, controller.signal)
      .then((response) => {
        if (controller.signal.aborted) return;
        setLedger({ key: requestKey, data: response });
        if (response.totalPages > 0 && page >= response.totalPages) {
          setPage(Math.max(0, response.totalPages - 1));
        }
      })
      .catch((cause) => {
        if (controller.signal.aborted) return;
        setLedger({ key: requestKey, error: describeApiError(cause) });
      });

    return () => controller.abort();
  }, [authenticated, token, filters, page, reloadKey, requestKey]);

  const handleSort = useCallback((column: string) => {
    setSort((current) => nextSort(current, column));
    setPage(0);
  }, []);

  const updateForm = useCallback(<K extends keyof FilterForm>(key: K, value: FilterForm[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    if (key !== "search") {
      setPage(0);
    }
  }, []);

  function resetFilters() {
    setForm(EMPTY_FILTERS);
    setDebouncedSearch("");
    setPage(0);
    setSort({ sort: "txTimestamp", direction: "desc" });
  }

  async function handleExport() {
    setExporting(true);
    setImportError(null);
    try {
      const { blob, filename } = await exportTransactions(filters, token);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (cause) {
      setImportError(describeApiError(cause));
    } finally {
      setExporting(false);
    }
  }

  async function handleStartSimulation() {
    setSimulationMessage("");
    try {
      await startSimulation(
        {
          accountCount: 10,
          txCount: 20,
          suspiciousPct: 20,
          scenario: "normal",
          seed: 42,
        },
        token,
      );
      setSimulationMessage("Synthetic feed ready.");
      setReloadKey((key) => key + 1);
    } catch (cause) {
      setImportError(describeApiError(cause));
    }
  }

  async function handleCsvImport(file: File | undefined) {
    if (!file) return;
    setImporting(true);
    setImportError(null);
    setImportResult(null);
    try {
      const result = await importTransactions(file, token);
      setImportResult(result);
      setReloadKey((key) => key + 1);
    } catch (cause) {
      setImportError(describeApiError(cause));
    } finally {
      setImporting(false);
      if (csvInputRef.current) csvInputRef.current.value = "";
    }
  }

  async function handleDatasetImport() {
    const file = datasetInputRef.current?.files?.[0];
    if (!file) {
      setImportError("Choose a dataset file to import.");
      return;
    }
    setImporting(true);
    setImportError(null);
    setImportResult(null);
    try {
      const alerts = alertsInputRef.current?.files?.[0] ?? null;
      const result = await importDataset(datasetFormat, file, token, alerts);
      setImportResult(result);
      setReloadKey((key) => key + 1);
    } catch (cause) {
      setImportError(describeApiError(cause));
    } finally {
      setImporting(false);
      if (datasetInputRef.current) datasetInputRef.current.value = "";
      if (alertsInputRef.current) alertsInputRef.current.value = "";
    }
  }

  if (!authenticated) {
    return (
      <div
        aria-busy="true"
        aria-live="polite"
        className="mx-auto w-full max-w-5xl px-5 py-16 sm:px-8"
      >
        <div className="h-8 w-56 animate-pulse rounded-md bg-canvas-deep" />
        <div className="mt-4 h-4 w-80 animate-pulse rounded bg-canvas-deep" />
        <div className="mt-10 h-64 animate-pulse rounded-xl bg-canvas-deep" />
        <span className="sr-only">Loading transactions</span>
      </div>
    );
  }

  const rows = data?.content ?? [];
  const totalElements = data?.totalElements ?? 0;
  const totalPages = data?.totalPages ?? 0;
  const currentPage = (data?.page ?? 0) + 1;

  return (
    <div className="mx-auto w-full max-w-6xl px-5 py-12 sm:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-eyebrow text-accent">Transaction intelligence</p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight text-ink">Transactions</h1>
          <p className="mt-2 max-w-2xl text-sm text-ink-muted">
            Search, filter and export the ledger. Open any row for the full record,
            then import new batches or public datasets.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" asChild>
            <Link href="/dashboard">Back to workspace</Link>
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => void handleStartSimulation()}
            disabled={!authenticated || loading}
          >
            Start simulation
          </Button>
          <Button variant="ghost" onClick={() => setReloadKey((key) => key + 1)}>
            <RefreshCw aria-hidden="true" />
            Refresh
          </Button>
        </div>
      </div>

      {importError ? (
        <Alert tone="error" className="mt-6">
          <AlertTitle>Import or export failed</AlertTitle>
          <AlertDescription>{importError}</AlertDescription>
        </Alert>
      ) : null}

      {simulationMessage ? (
        <p className="mt-6 text-sm text-ink-muted">{simulationMessage}</p>
      ) : null}
      {importResult ? (
        <Alert tone={importResult.failed > 0 ? "warning" : "success"} className="mt-6">
          <AlertTitle>{describeImportResult(importResult)}</AlertTitle>
          <AlertDescription>
            {importResult.errors.length > 0
              ? importResult.errors.slice(0, 3).join(" ")
              : "Rows were ingested with CSV-injection protection applied."}
          </AlertDescription>
        </Alert>
      ) : null}

      <Card className="mt-6">
        <CardHeader className="gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <CardTitle>Filters</CardTitle>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" onClick={resetFilters}>
                Reset
              </Button>
              <Button variant="secondary" size="sm" onClick={handleExport} disabled={exporting}>
                <Download aria-hidden="true" />
                {exporting ? "Exporting…" : "Export CSV"}
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 md:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))]">
            <div>
              <Label htmlFor="tx-search">Search</Label>
              <div className="relative mt-1">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-muted"
                />
                <Input
                  id="tx-search"
                  className="pl-9"
                  placeholder="Account, description, idempotency key"
                  value={form.search}
                  onChange={(event) => updateForm("search", event.target.value)}
                />
              </div>
            </div>
            <div>
              <Label htmlFor="tx-status">Status</Label>
              <select
                id="tx-status"
                className="mt-1 flex h-10 w-full rounded-lg border border-line-strong bg-surface px-3 text-sm text-ink shadow-sm focus-visible:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/25"
                value={form.status}
                onChange={(event) => updateForm("status", event.target.value)}
              >
                <option value="">All statuses</option>
                {STATUS_OPTIONS.map((status) => (
                  <option key={status} value={status}>
                    {statusLabel(status)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label htmlFor="tx-type">Type</Label>
              <select
                id="tx-type"
                className="mt-1 flex h-10 w-full rounded-lg border border-line-strong bg-surface px-3 text-sm text-ink shadow-sm focus-visible:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/25"
                value={form.txType}
                onChange={(event) => updateForm("txType", event.target.value)}
              >
                <option value="">All types</option>
                {TX_TYPE_OPTIONS.map((type) => (
                  <option key={type} value={type}>
                    {type}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label htmlFor="tx-channel">Channel</Label>
              <select
                id="tx-channel"
                className="mt-1 flex h-10 w-full rounded-lg border border-line-strong bg-surface px-3 text-sm text-ink shadow-sm focus-visible:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/25"
                value={form.channel}
                onChange={(event) => updateForm("channel", event.target.value)}
              >
                <option value="">All channels</option>
                {CHANNEL_OPTIONS.map((channel) => (
                  <option key={channel} value={channel}>
                    {channel}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-5">
            <div className="flex items-center gap-2">
              <Filter aria-hidden="true" className="size-4 text-ink-muted" />
              <span className="text-sm text-ink-muted">Signals</span>
            </div>
            <label className="flex items-center gap-2 text-sm text-ink-soft">
              <input
                type="checkbox"
                className="size-4 rounded border-line-strong text-accent focus-visible:ring-accent/40"
                checked={form.flagged === "true"}
                onChange={(event) => updateForm("flagged", event.target.checked ? "true" : "")}
              />
              Flagged only
            </label>
            <label className="flex items-center gap-2 text-sm text-ink-soft">
              <input
                type="checkbox"
                className="size-4 rounded border-line-strong text-accent focus-visible:ring-accent/40"
                checked={form.synthetic === "true"}
                onChange={(event) => updateForm("synthetic", event.target.checked ? "true" : "")}
              />
              Synthetic only
            </label>
          </div>
        </CardContent>
      </Card>

      <Card className="mt-6 overflow-hidden">
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-3">
          <CardTitle>
            Ledger{" "}
            <span className="font-normal text-ink-muted">
              ({totalElements.toLocaleString()} records)
            </span>
          </CardTitle>
          {loading ? <Badge tone="accent">Loading…</Badge> : null}
        </CardHeader>

        {error ? (
          <CardContent>
            <Alert tone="error">
              <AlertTitle>Could not load transactions</AlertTitle>
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          </CardContent>
        ) : (
          <>
            <div className="overflow-x-auto border-y border-line">
              <table className="w-full min-w-[900px] border-collapse text-sm">
                <caption className="sr-only">
                  Transactions, sortable by timestamp, amount and risk score.
                </caption>
                <thead className="bg-surface-muted text-left text-xs uppercase tracking-[0.12em] text-ink-muted">
                  <tr>
                    <SortableHeader
                      label="Timestamp"
                      column="txTimestamp"
                      sort={sort}
                      onSort={handleSort}
                    />
                    <th scope="col" className="px-4 py-3 font-medium">Sender</th>
                    <th scope="col" className="px-4 py-3 font-medium">Receiver</th>
                    <SortableHeader
                      label="Amount"
                      column="amount"
                      sort={sort}
                      onSort={handleSort}
                      align="right"
                    />
                    <th scope="col" className="px-4 py-3 font-medium">Type</th>
                    <th scope="col" className="px-4 py-3 font-medium">Channel</th>
                    <th scope="col" className="px-4 py-3 font-medium">Status</th>
                    <SortableHeader
                      label="Risk"
                      column="riskScore"
                      sort={sort}
                      onSort={handleSort}
                      align="right"
                    />
                  </tr>
                </thead>
                <tbody>
                  {rows.length === 0 && !loading ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-16 text-center text-ink-muted">
                        No transactions match these filters yet.
                      </td>
                    </tr>
                  ) : null}
                  {rows.map((tx) => (
                    <tr
                      key={tx.id}
                      className="cursor-pointer border-t border-line/70 transition-colors hover:bg-surface-muted"
                      onClick={() => setSelected(tx)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          setSelected(tx);
                        }
                      }}
                      tabIndex={0}
                      aria-label={`Open transaction ${tx.id}`}
                    >
                      <td className="whitespace-nowrap px-4 py-3 text-ink-soft">
                        {formatTimestamp(tx.txTimestamp)}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-ink" title={tx.senderAccountNumber}>
                        {shortAccount(tx.senderAccountNumber)}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-ink" title={tx.receiverAccountNumber}>
                        {shortAccount(tx.receiverAccountNumber)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-medium text-ink">
                        {formatAmount(tx.amount, tx.currency)}
                      </td>
                      <td className="px-4 py-3 text-ink-soft">{tx.txType}</td>
                      <td className="px-4 py-3 text-ink-soft">{tx.channel}</td>
                      <td className="px-4 py-3">
                        <Badge tone={statusTone(tx.status)}>{statusLabel(tx.status)}</Badge>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Badge tone={riskTone(tx.riskScore)}>
                          {Number(tx.riskScore).toFixed(0)}
                        </Badge>
                        {flaggedLabel(tx) ? (
                          <span className="mt-1 block text-[11px] text-ink-muted">
                            {flaggedLabel(tx)}
                          </span>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
              <p className="text-ink-muted">
                Page {totalPages === 0 ? 0 : currentPage} of {totalPages} · {PAGE_SIZE} per page
              </p>
              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setPage((value) => Math.max(0, value - 1))}
                  disabled={!data || data.first || loading}
                >
                  <ChevronLeft aria-hidden="true" />
                  Previous
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setPage((value) => value + 1)}
                  disabled={!data || data.last || loading}
                >
                  Next
                  <ChevronRight aria-hidden="true" />
                </Button>
              </div>
            </div>
          </>
        )}
      </Card>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle>Data tools</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-6 md:grid-cols-2">
          <div className="space-y-3">
            <div>
              <p className="text-sm font-medium text-ink">Import CSV</p>
              <p className="mt-1 text-sm text-ink-muted">
                Upload a ledger export. Formula-injection prefixes are neutralised
                server-side before storage.
              </p>
            </div>
            <input
              ref={csvInputRef}
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              aria-label="CSV file to import"
              onChange={(event) => void handleCsvImport(event.target.files?.[0])}
            />
            <Button
              variant="secondary"
              onClick={() => csvInputRef.current?.click()}
              disabled={importing}
            >
              <Upload aria-hidden="true" />
              {importing ? "Importing…" : "Choose CSV"}
            </Button>
          </div>

          <div className="space-y-3">
            <div>
              <p className="text-sm font-medium text-ink">Import public dataset</p>
              <p className="mt-1 text-sm text-ink-muted">
                PaySim or IBM AMLSim. Optional alerts file flags alerted accounts.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Dataset format"
                className="flex h-10 rounded-lg border border-line-strong bg-surface px-3 text-sm text-ink shadow-sm focus-visible:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/25"
                value={datasetFormat}
                onChange={(event) => setDatasetFormat(event.target.value as "PAYSIM" | "AMLSIM")}
              >
                <option value="PAYSIM">PaySim</option>
                <option value="AMLSIM">IBM AMLSim</option>
              </select>
              <input
                ref={datasetInputRef}
                type="file"
                accept=".csv,text/csv"
                className="sr-only"
                aria-label="Dataset transaction file"
              />
              <input
                ref={alertsInputRef}
                type="file"
                accept=".csv,text/csv"
                className="sr-only"
                aria-label="Optional AMLSim alerts file"
              />
              <Button
                variant="secondary"
                size="sm"
                onClick={() => datasetInputRef.current?.click()}
                disabled={importing}
              >
                <FileUp aria-hidden="true" />
                Transactions file
              </Button>
              {datasetFormat === "AMLSIM" ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => alertsInputRef.current?.click()}
                  disabled={importing}
                >
                  Alerts file
                </Button>
              ) : null}
              <Button size="sm" onClick={() => void handleDatasetImport()} disabled={importing}>
                {importing ? "Importing…" : "Import dataset"}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      <TransactionDrawer transaction={selected} onClose={() => setSelected(null)} />
    </div>
  );
}

function SortableHeader({
  label,
  column,
  sort,
  onSort,
  align = "left",
}: {
  label: string;
  column: string;
  sort: SortState;
  onSort: (column: string) => void;
  align?: "left" | "right";
}) {
  const active = sort.sort === column;
  return (
    <th
      scope="col"
      aria-sort={ariaSort(sort, column)}
      className={`px-4 py-3 font-medium ${align === "right" ? "text-right" : ""}`}
    >
      <button
        type="button"
        onClick={() => onSort(column)}
        className={`inline-flex items-center gap-1 rounded text-xs uppercase tracking-[0.12em] transition-colors hover:text-ink ${
          active ? "text-ink" : ""
        }`}
      >
        {label}
        {active ? (
          sort.direction === "asc" ? (
            <ArrowUp aria-hidden="true" className="size-3" />
          ) : (
            <ArrowDown aria-hidden="true" className="size-3" />
          )
        ) : null}
      </button>
    </th>
  );
}
