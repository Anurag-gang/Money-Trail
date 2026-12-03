"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  describeApiError,
  getDashboardSummary,
  streamEventsUrl,
  type DashboardSummaryResponse,
} from "@/lib/api";
import { clearSession, isSessionExpired, loadSession } from "@/lib/session";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const subscribeToNothing = () => () => {};

const rangeOptions = ["24h", "7d", "30d"] as const;
type DashboardRange = (typeof rangeOptions)[number];

type LiveUpdate = {
  id: string;
  amount: string | null;
  flagged: boolean;
};

type StreamEventPayload = {
  aggregateId?: unknown;
  type?: unknown;
  payload?: unknown;
};

function readSession() {
  return loadSession();
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : null;
}

function parseStreamEvent(data: string | null): StreamEventPayload | null {
  if (!data) return null;
  try {
    return asRecord(JSON.parse(data)) as StreamEventPayload | null;
  } catch {
    return null;
  }
}

function readLiveUpdate(event: Event): LiveUpdate | null {
  const message = parseStreamEvent((event as MessageEvent<string>).data);
  if (!message) return null;

  const payload = asRecord(message.payload);
  const aggregateId =
    typeof message.aggregateId === "string" && message.aggregateId
      ? message.aggregateId
      : typeof payload?.transactionId === "string"
        ? payload.transactionId
        : null;
  if (!aggregateId) return null;

  const amount = payload?.amount;
  return {
    id: aggregateId,
    amount:
      typeof amount === "string" || typeof amount === "number"
        ? String(amount)
        : null,
    flagged: payload?.isFlagged === true,
  };
}

function formatCount(value: number): string {
  return new Intl.NumberFormat("en-US").format(value);
}

function formatMoney(value: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(value);
}

function DetectionChart({
  distribution,
}: {
  distribution: Record<string, number>;
}) {
  const entries = Object.entries(distribution);
  const maxValue = Math.max(1, ...entries.map(([, value]) => value));
  const chartWidth = 640;
  const chartHeight = 240;
  const plotBottom = 190;
  const plotHeight = 140;
  const slotWidth = entries.length ? 520 / entries.length : 520;
  const barWidth = Math.min(120, Math.max(28, slotWidth - 40));

  return (
    <Card className="mt-6">
      <CardHeader className="flex-row items-end justify-between gap-4">
        <div>
          <CardTitle>Transaction detection</CardTitle>
          <p className="mt-1 text-sm text-ink-muted">
            Detection mix for the selected window
          </p>
        </div>
        <Badge tone="accent">live ledger</Badge>
      </CardHeader>
      <CardContent>
        <svg
          role="img"
          aria-label="Transaction detection distribution"
          width={chartWidth}
          height={chartHeight}
          viewBox={`0 0 ${chartWidth} ${chartHeight}`}
          className="h-60 w-full"
        >
          <line x1="48" y1="50" x2="608" y2="50" stroke="var(--line)" />
          <line x1="48" y1="120" x2="608" y2="120" stroke="var(--line)" />
          <line x1="48" y1={plotBottom} x2="608" y2={plotBottom} stroke="var(--line-strong)" />
          <text x="12" y="54" fill="var(--ink-muted)" fontSize="11">
            {maxValue}
          </text>
          <text x="12" y="194" fill="var(--ink-muted)" fontSize="11">
            0
          </text>
          {entries.map(([label, value], index) => {
            const barHeight = Math.max(4, (value / maxValue) * plotHeight);
            const x = 68 + index * slotWidth + (slotWidth - barWidth) / 2;
            const y = plotBottom - barHeight;
            return (
              <g key={label}>
                <rect
                  x={x}
                  y={y}
                  width={barWidth}
                  height={barHeight}
                  rx="4"
                  fill={index % 2 === 0 ? "var(--accent)" : "var(--teal)"}
                />
                <text
                  x={x + barWidth / 2}
                  y={y - 8}
                  textAnchor="middle"
                  fill="var(--ink-soft)"
                  fontSize="12"
                >
                  {formatCount(value)}
                </text>
                <text
                  x={x + barWidth / 2}
                  y={plotBottom + 24}
                  textAnchor="middle"
                  fill="var(--ink-muted)"
                  fontSize="12"
                >
                  {label}
                </text>
              </g>
            );
          })}
          {entries.length === 0 ? (
            <text x="328" y="110" textAnchor="middle" fill="var(--ink-muted)" fontSize="14">
              No detections in this range
            </text>
          ) : null}
        </svg>
      </CardContent>
    </Card>
  );
}

export function DashboardGate() {
  const router = useRouter();
  const mounted = useSyncExternalStore(
    subscribeToNothing,
    () => true,
    () => false,
  );
  const [session] = useState(readSession);
  const [range, setRange] = useState<DashboardRange>("24h");
  const [summary, setSummary] = useState<DashboardSummaryResponse | null>(null);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [liveUpdate, setLiveUpdate] = useState<LiveUpdate | null>(null);

  const expired = session ? isSessionExpired(session) : true;
  const authenticated = mounted && Boolean(session) && !expired;
  const token = session?.accessToken;

  useEffect(() => {
    if (!mounted || !session || isSessionExpired(session)) {
      clearSession();
      router.replace("/login");
    }
  }, [mounted, session, router]);

  useEffect(() => {
    if (!authenticated || !token) return;
    let active = true;

    getDashboardSummary({ window: range }, token)
      .then((response) => {
        if (!active) return;
        setSummary(response);
        setSummaryError(null);
      })
      .catch((error: unknown) => {
        if (!active) return;
        setSummaryError(describeApiError(error));
      });

    return () => {
      active = false;
    };
  }, [authenticated, token, range]);

  useEffect(() => {
    if (!authenticated || !token) return;

    const source = new EventSource(streamEventsUrl(token));
    const handleEvent = (event: Event) => {
      const update = readLiveUpdate(event);
      if (update) setLiveUpdate(update);
    };

    source.addEventListener("transaction.synthetic", handleEvent);
    source.addEventListener("transaction.created", handleEvent);

    return () => {
      source.removeEventListener("transaction.synthetic", handleEvent);
      source.removeEventListener("transaction.created", handleEvent);
      source.close();
    };
  }, [authenticated, token]);

  function handleSignOut() {
    clearSession();
    router.replace("/login");
    router.refresh();
  }

  function handleRangeChange() {
    const currentIndex = rangeOptions.indexOf(range);
    setRange(rangeOptions[(currentIndex + 1) % rangeOptions.length]);
  }

  if (!authenticated) {
    if (!mounted || !session) {
      return (
        <div
          aria-busy="true"
          aria-live="polite"
          className="mx-auto w-full max-w-4xl px-5 py-16 sm:px-8"
        >
          <div className="h-8 w-56 animate-pulse rounded-md bg-canvas-deep" />
          <div className="mt-4 h-4 w-80 animate-pulse rounded bg-canvas-deep" />
          <div className="mt-10 grid gap-4 sm:grid-cols-3">
            {[0, 1, 2].map((key) => (
              <div key={key} className="h-40 animate-pulse rounded-xl bg-canvas-deep" />
            ))}
          </div>
          <span className="sr-only">Loading workspace</span>
        </div>
      );
    }

    return (
      <div className="mx-auto w-full max-w-md px-5 py-24 text-center sm:px-8">
        <p className="text-sm text-ink-muted">
          Your session expired. Redirecting to sign in…{" "}
          <Link className="text-accent underline-offset-4 hover:underline" href="/login">
            Continue
          </Link>
        </p>
      </div>
    );
  }

  const { user } = session!;
  const metrics = [
    {
      label: "Total transactions",
      value: summary ? formatCount(summary.totalTransactions) : "—",
      tone: "accent" as const,
    },
    {
      label: "Flagged transactions",
      value: summary ? formatCount(summary.flaggedTransactions) : "—",
      tone: "crimson" as const,
    },
    {
      label: "High-risk accounts",
      value: summary ? formatCount(summary.highRiskAccounts) : "—",
      tone: "amber" as const,
    },
    {
      label: "Active investigations",
      value: summary ? formatCount(summary.activeInvestigations) : "—",
      tone: "violet" as const,
    },
  ];

  return (
    <div className="mx-auto w-full max-w-6xl px-5 py-12 sm:px-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-eyebrow text-accent">Command Center</p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight text-ink">
            Money Trail overview
          </h1>
          <p className="mt-2 text-sm text-ink-muted">
            Signed in as {user.fullName?.split(" ")[0] || user.username} · {user.role}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            aria-label={`Range: ${range}`}
            onClick={handleRangeChange}
          >
            Range: {range}
          </Button>
          <Button type="button" variant="ghost" onClick={handleSignOut}>
            Sign out
          </Button>
        </div>
      </div>

      {summaryError ? (
        <p role="alert" className="mt-6 rounded-lg border border-crimson/25 bg-crimson-soft px-4 py-3 text-sm text-crimson">
          {summaryError}
        </p>
      ) : null}

      {liveUpdate ? (
        <div
          aria-live="polite"
          className="mt-6 flex flex-wrap items-center gap-3 rounded-lg border border-teal/25 bg-teal-soft px-4 py-3 text-sm text-teal"
        >
          <Badge tone="teal">live update</Badge>
          <span className="font-mono text-xs">{liveUpdate.id}</span>
          {liveUpdate.amount ? <span>Amount {liveUpdate.amount}</span> : null}
          {liveUpdate.flagged ? <Badge tone="crimson">flagged</Badge> : null}
        </div>
      ) : null}

      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {metrics.map((metric) => (
          <Card key={metric.label}>
            <CardHeader className="gap-3 pb-3">
              <CardTitle className="text-sm font-medium text-ink-muted">
                {metric.label}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-3xl font-semibold tracking-tight text-ink">
                {metric.value}
              </p>
              <Badge tone={metric.tone} className="mt-3">
                current window
              </Badge>
            </CardContent>
          </Card>
        ))}
      </div>

      <DetectionChart distribution={summary?.detectionDistribution ?? {}} />

      <div className="mt-6 grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>Recent alerts</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {summary?.recentAlerts.length ? (
              summary.recentAlerts.map((alert) => (
                <div key={alert.id} className="flex items-start justify-between gap-3">
                  <p className="text-sm text-ink-soft">{alert.message}</p>
                  <Badge tone="crimson">{alert.severity}</Badge>
                </div>
              ))
            ) : (
              <p className="text-sm text-ink-muted">No recent alerts.</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Network activity</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="text-ink-muted">Transaction velocity</span>
              <span className="font-medium text-ink">
                {summary ? `${summary.transactionVelocity.toFixed(1)}/min` : "—"}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="text-ink-muted">Total volume</span>
              <span className="font-medium text-ink">
                {summary ? formatMoney(summary.totalVolume) : "—"}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="text-ink-muted">Average risk score</span>
              <span className="font-medium text-ink">
                {summary ? summary.averageRiskScore.toFixed(1) : "—"}
              </span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>System health</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {summary ? (
              Object.entries(summary.systemHealth).map(([service, status]) => (
                <div key={service} className="flex items-center justify-between gap-3 text-sm">
                  <span className="capitalize text-ink-muted">{service}</span>
                  <Badge tone={status === "UP" ? "success" : "crimson"}>{status}</Badge>
                </div>
              ))
            ) : (
              <p className="text-sm text-ink-muted">Checking services…</p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
