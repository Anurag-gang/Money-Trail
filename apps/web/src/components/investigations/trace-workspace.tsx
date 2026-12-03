"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  FilePlus2,
  GitBranch,
  Repeat2,
  Route,
  Search,
  Split,
  TrendingUp,
} from "lucide-react";
import {
  createCase,
  describeApiError,
  traceFunds,
  type CaseResponse,
  type TraceResponse,
} from "@/lib/api";
import { clearSession, isSessionExpired, loadSession } from "@/lib/session";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { formatAmount, riskTone } from "@/lib/transactions";

const subscribeToNothing = () => () => {};

function numeric(value: number | string | null | undefined): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function uniqueAccountNumbers(values: Array<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    if (!value || seen.has(value)) continue;
    seen.add(value);
    result.push(value);
  }
  return result;
}

export function TraceWorkspace() {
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

  const [sourceAccount, setSourceAccount] = useState("");
  const [targetAccount, setTargetAccount] = useState("");
  const [maxDepth, setMaxDepth] = useState("3");
  const [minAmount, setMinAmount] = useState("100");

  const [result, setResult] = useState<TraceResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [caseResult, setCaseResult] = useState<CaseResponse | null>(null);
  const [caseError, setCaseError] = useState<string | null>(null);
  const [attaching, setAttaching] = useState(false);

  useEffect(() => {
    if (!mounted) return;
    if (!session || isSessionExpired(session)) {
      clearSession();
      router.replace("/login");
    }
  }, [mounted, session, router]);

  const destinationAccounts = useMemo(() => {
    if (!result) return [];
    const terminal = result.nodes
      .filter((node) => node.outDegree === 0)
      .map((node) => node.accountNumber);
    const pathEnds = result.paths.map(
      (path) => path.accounts[path.accounts.length - 1],
    );
    return uniqueAccountNumbers([result.targetAccount, ...terminal, ...pathEnds]);
  }, [result]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token) return;

    const trimmedSource = sourceAccount.trim();
    if (!trimmedSource) {
      setError("Enter a source account to trace.");
      return;
    }

    const parsedDepth = Number(maxDepth);
    const parsedMinAmount = Number(minAmount);

    setLoading(true);
    setError(null);
    setCaseResult(null);
    setCaseError(null);
    try {
      const response = await traceFunds(
        {
          sourceAccount: trimmedSource,
          targetAccount: targetAccount.trim() || undefined,
          maxDepth: Number.isFinite(parsedDepth) ? parsedDepth : undefined,
          minAmount: Number.isFinite(parsedMinAmount)
            ? parsedMinAmount
            : undefined,
        },
        token,
      );
      setResult(response);
    } catch (cause) {
      setError(describeApiError(cause));
      setResult(null);
    } finally {
      setLoading(false);
    }
  }

  async function handleAttach() {
    if (!token || !result) return;
    setAttaching(true);
    setCaseError(null);
    try {
      const created = await createCase(
        {
          title: `Trace evidence: ${result.sourceAccount}`,
          description: `Follow-the-money trace from ${result.sourceAccount} to ${
            result.targetAccount ?? "terminal accounts"
          } across ${result.transactionCount} transfers.`,
          priority: "HIGH",
        },
        token,
      );
      setCaseResult(created);
    } catch (cause) {
      setCaseError(describeApiError(cause));
    } finally {
      setAttaching(false);
    }
  }

  const metrics = result
    ? [
        {
          label: "Gross volume",
          value: numeric(result.grossVolume),
          hint: "Total value of every traversed transfer.",
        },
        {
          label: "Unique transaction sum",
          value: numeric(result.uniqueTransactionSum),
          hint: "Each transfer counted once, without duplication.",
        },
        {
          label: "Estimated fund flow",
          value: numeric(result.estimatedFundFlow),
          hint: "Value that plausibly reached terminal accounts.",
        },
      ]
    : [];

  return (
    <div className="mx-auto w-full max-w-7xl px-5 py-10 sm:px-8">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-eyebrow text-ink-muted">Follow the money</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-ink">
            Multi-hop fund trace
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-muted">
            Walk outward from a source account to reconstruct the money trail.
            Separate gross volume from unique transaction value and estimated
            fund flow, then attach the evidence to a case.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="accent">Trace engine</Badge>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={!result || attaching}
            onClick={handleAttach}
          >
            <FilePlus2 aria-hidden="true" />
            {attaching ? "Attaching…" : "Attach evidence to case"}
          </Button>
        </div>
      </header>

      {error ? (
        <Alert tone="error" className="mt-6">
          <AlertTitle>Could not run the trace</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      {caseError ? (
        <Alert tone="error" className="mt-6">
          <AlertTitle>Could not attach the evidence</AlertTitle>
          <AlertDescription>{caseError}</AlertDescription>
        </Alert>
      ) : null}

      {caseResult ? (
        <Alert tone="success" className="mt-6">
          <AlertTitle>Evidence attached</AlertTitle>
          <AlertDescription>
            Linked to case{" "}
            <span className="font-mono font-semibold">
              {caseResult.caseNumber ?? caseResult.id}
            </span>
            .
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="mt-6 grid gap-4 lg:grid-cols-[minmax(0,340px)_minmax(0,1fr)]">
        <Card>
          <CardHeader>
            <CardTitle>Trace parameters</CardTitle>
          </CardHeader>
          <CardContent>
            <form className="space-y-4" onSubmit={handleSubmit}>
              <div className="space-y-1.5">
                <Label htmlFor="trace-source">Source account</Label>
                <div className="relative">
                  <Search
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-muted"
                  />
                  <Input
                    id="trace-source"
                    value={sourceAccount}
                    placeholder="Source account number"
                    className="pl-9 font-mono"
                    autoComplete="off"
                    onChange={(event) => setSourceAccount(event.target.value)}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="trace-target">Target account (optional)</Label>
                <Input
                  id="trace-target"
                  value={targetAccount}
                  placeholder="Destination account number"
                  className="font-mono"
                  autoComplete="off"
                  onChange={(event) => setTargetAccount(event.target.value)}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="trace-depth">Max hop depth</Label>
                  <Input
                    id="trace-depth"
                    type="number"
                    min={1}
                    max={10}
                    value={maxDepth}
                    onChange={(event) => setMaxDepth(event.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="trace-min-amount">Minimum amount</Label>
                  <Input
                    id="trace-min-amount"
                    type="number"
                    min={0}
                    step="0.01"
                    value={minAmount}
                    onChange={(event) => setMinAmount(event.target.value)}
                  />
                </div>
              </div>

              <Button type="submit" className="w-full" disabled={loading || !authenticated}>
                <Route aria-hidden="true" />
                {loading ? "Tracing…" : "Run trace"}
              </Button>
            </form>
          </CardContent>
        </Card>

        <div className="space-y-4">
          {!result ? (
            <Card>
              <CardHeader>
                <CardTitle>Awaiting a trace</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm leading-relaxed text-ink-muted">
                <p>
                  Enter a source account and run the trace to see the reachable
                  network, fund-flow metrics, cycles, and repeated transfers.
                </p>
                <p className="flex items-center gap-2 text-xs">
                  <GitBranch aria-hidden="true" className="size-4" />
                  Traversal respects the hop depth and minimum amount filters.
                </p>
              </CardContent>
            </Card>
          ) : (
            <>
              <Card>
                <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
                  <CardTitle>Trace chain</CardTitle>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="neutral">{result.hopCount} hops</Badge>
                    <Badge tone="neutral">
                      {result.transactionCount} transfers
                    </Badge>
                    <Badge tone="neutral">
                      depth {result.maxDepth}
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div>
                    <p className="text-xs text-ink-muted">Source</p>
                    <p className="mt-1 break-all font-mono text-sm font-semibold text-ink">
                      {result.sourceAccount}
                    </p>
                  </div>

                  <div>
                    <p className="text-xs text-ink-muted">
                      Destination accounts
                    </p>
                    {destinationAccounts.length === 0 ? (
                      <p className="mt-1 text-sm text-ink-muted">
                        No terminal accounts reached at this depth.
                      </p>
                    ) : (
                      <ul className="mt-1.5 flex flex-wrap gap-2">
                        {destinationAccounts.map((account) => (
                          <li
                            key={account}
                            className="break-all rounded-lg border border-line bg-surface-muted px-2.5 py-1 font-mono text-xs text-ink-soft"
                          >
                            {account}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {result.paths.length > 0 ? (
                    <div>
                      <p className="text-xs text-ink-muted">Money trails</p>
                      <ul className="mt-1.5 space-y-2">
                        {result.paths.slice(0, 6).map((path, index) => (
                          <li
                            key={`${path.accounts.join("-")}-${index}`}
                            className="flex flex-col gap-1 rounded-lg border border-line bg-surface-muted px-3 py-2 text-xs sm:flex-row sm:items-center sm:justify-between"
                          >
                            <span className="flex flex-wrap items-center gap-1 font-mono text-ink-soft">
                              {path.accounts.map((account, accountIndex) => (
                                <span
                                  key={`${account}-${accountIndex}`}
                                  className="flex items-center gap-1"
                                >
                                  {accountIndex > 0 ? (
                                    <ArrowRight
                                      aria-hidden="true"
                                      className="size-3 text-ink-muted"
                                    />
                                  ) : null}
                                  {account}
                                </span>
                              ))}
                            </span>
                            <span className="shrink-0 font-medium text-ink">
                              {formatAmount(path.amount)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </CardContent>
              </Card>

              <section
                role="region"
                aria-label="Fund flow summary"
                className="rounded-xl border border-line bg-surface p-5 shadow-card"
              >
                <div className="flex items-center gap-2">
                  <TrendingUp aria-hidden="true" className="size-4 text-accent" />
                  <h2 className="text-sm font-semibold text-ink">
                    Fund flow summary
                  </h2>
                </div>
                <dl className="mt-4 grid gap-3 sm:grid-cols-3">
                  {metrics.map((metric) => (
                    <div
                      key={metric.label}
                      className="rounded-lg border border-line bg-surface-muted px-3 py-3"
                    >
                      <dt className="text-xs text-ink-muted">{metric.label}</dt>
                      <dd className="mt-1 text-lg font-semibold tracking-tight text-ink">
                        {formatAmount(metric.value)}
                      </dd>
                      <p className="mt-1 text-[11px] leading-relaxed text-ink-muted">
                        {metric.hint}
                      </p>
                    </div>
                  ))}
                </dl>
              </section>

              <div className="grid gap-4 md:grid-cols-2">
                <Card>
                  <CardHeader className="flex-row items-center justify-between gap-2">
                    <CardTitle className="flex items-center gap-2">
                      <Repeat2 aria-hidden="true" className="size-4 text-amber" />
                      Circular transfers
                    </CardTitle>
                    <Badge tone={result.cycles.length > 0 ? "amber" : "neutral"}>
                      {result.cycles.length}
                    </Badge>
                  </CardHeader>
                  <CardContent>
                    {result.cycles.length === 0 ? (
                      <p className="text-sm text-ink-muted">
                        No cycles detected in the traversed window.
                      </p>
                    ) : (
                      <ul className="space-y-2 text-xs">
                        {result.cycles.slice(0, 6).map((cycle, index) => (
                          <li
                            key={`${cycle.join("-")}-${index}`}
                            className="break-all rounded-lg border border-amber/25 bg-amber-soft px-3 py-2 font-mono text-amber"
                          >
                            {cycle.join(" → ")}
                          </li>
                        ))}
                      </ul>
                    )}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="flex-row items-center justify-between gap-2">
                    <CardTitle className="flex items-center gap-2">
                      <Split aria-hidden="true" className="size-4 text-violet" />
                      Repeated transfers
                    </CardTitle>
                    <Badge
                      tone={result.repeatedTransfers.length > 0 ? "violet" : "neutral"}
                    >
                      {result.repeatedTransfers.length}
                    </Badge>
                  </CardHeader>
                  <CardContent>
                    {result.repeatedTransfers.length === 0 ? (
                      <p className="text-sm text-ink-muted">
                        No account pairs transferred more than once.
                      </p>
                    ) : (
                      <ul className="space-y-2 text-xs">
                        {result.repeatedTransfers.slice(0, 6).map((repeat) => (
                          <li
                            key={`${repeat.senderAccount}-${repeat.receiverAccount}`}
                            className="flex flex-col gap-1 border-b border-line pb-2 last:border-none last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                          >
                            <span className="break-all font-mono text-ink-soft">
                              {repeat.senderAccount} → {repeat.receiverAccount}
                            </span>
                            <span className="shrink-0 text-ink">
                              {repeat.count}× · {formatAmount(repeat.totalAmount)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </CardContent>
                </Card>
              </div>

              <Card>
                <CardHeader className="flex-row items-center justify-between gap-2">
                  <CardTitle>Intermediary accounts</CardTitle>
                  <Badge
                    tone={result.intermediaries.length > 0 ? "crimson" : "neutral"}
                  >
                    {result.intermediaries.length}
                  </Badge>
                </CardHeader>
                <CardContent>
                  {result.intermediaries.length === 0 ? (
                    <p className="text-sm text-ink-muted">
                      No pass-through accounts detected.
                    </p>
                  ) : (
                    <ul className="grid gap-2 sm:grid-cols-2">
                      {result.intermediaries.slice(0, 8).map((account) => (
                        <li
                          key={account.id}
                          className="flex items-center justify-between gap-2 rounded-lg border border-line px-3 py-2 text-xs"
                        >
                          <span className="break-all font-mono text-ink-soft">
                            {account.accountNumber}
                          </span>
                          <Badge tone={riskTone(account.riskScore)}>
                            {account.riskTier}
                          </Badge>
                        </li>
                      ))}
                    </ul>
                  )}
                </CardContent>
              </Card>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
