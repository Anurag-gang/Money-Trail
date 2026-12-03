"use client";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import {
  Expand,
  Network,
  RefreshCw,
  Route,
  Search,
  ShieldAlert,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  describeApiError,
  expandNetworkNode,
  getNetworkGraph,
  rebuildNetworkGraph,
  type NetworkGraphFilters,
  type NetworkGraphNode,
  type NetworkGraphResponse,
} from "@/lib/api";
import { clearSession, isSessionExpired, loadSession } from "@/lib/session";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { formatAmount, riskTone, shortAccount } from "@/lib/transactions";

const subscribeToNothing = () => () => {};
const SEARCH_DEBOUNCE_MS = 250;
const GRAPH_WIDTH = 900;
const GRAPH_HEIGHT = 520;
const MIN_ZOOM = 50;
const MAX_ZOOM = 200;
const ZOOM_STEP = 10;
const SUSPICIOUS_RISK_SCORE = 75;

const RISK_TIERS = ["LOW", "MEDIUM", "HIGH", "CRITICAL"] as const;

function numeric(value: number | string | null | undefined): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function layoutNodes(nodes: NetworkGraphNode[]) {
  const positions = new Map<string, { x: number; y: number }>();
  const centerX = GRAPH_WIDTH / 2;
  const centerY = GRAPH_HEIGHT / 2;
  const radius =
    nodes.length <= 1 ? 0 : Math.min(205, 70 + nodes.length * 11);

  nodes.forEach((node, index) => {
    const angle =
      (2 * Math.PI * index) / Math.max(1, nodes.length) - Math.PI / 2;
    positions.set(node.accountNumber, {
      x: centerX + Math.cos(angle) * radius,
      y: centerY + Math.sin(angle) * radius,
    });
  });

  return positions;
}

export function NetworkWorkspace() {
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

  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [riskTier, setRiskTier] = useState("");
  const [highlightSuspicious, setHighlightSuspicious] = useState(false);
  const [zoom, setZoom] = useState(100);
  const [pathMode, setPathMode] = useState(false);
  const [selected, setSelected] = useState<NetworkGraphNode | null>(null);
  const [result, setResult] = useState<{
    key: string;
    data?: NetworkGraphResponse;
    error?: string;
  } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [expanding, setExpanding] = useState(false);
  const [rebuilding, setRebuilding] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!mounted) return;
    if (!session || isSessionExpired(session)) {
      clearSession();
      router.replace("/login");
    }
  }, [mounted, session, router]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search.trim());
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [search]);

  const filters = useMemo<NetworkGraphFilters>(
    () => ({
      search: debouncedSearch || undefined,
      riskTier: riskTier || undefined,
      limit: 200,
    }),
    [debouncedSearch, riskTier],
  );

  const requestKey = useMemo(
    () => `${reloadKey}:${JSON.stringify(filters)}`,
    [filters, reloadKey],
  );
  const isCurrent = result?.key === requestKey;
  const graph = isCurrent ? (result?.data ?? null) : null;
  const loadError = isCurrent ? (result?.error ?? null) : null;
  const error = loadError ?? actionError;
  const loading = authenticated && !isCurrent;

  useEffect(() => {
    if (!authenticated || !token) return;
    const controller = new AbortController();

    getNetworkGraph(filters, token, controller.signal)
      .then((response) => {
        if (controller.signal.aborted) return;
        setResult({ key: requestKey, data: response });
        setSelected((current) => {
          if (!current) return null;
          return (
            response.nodes.find((node) => node.id === current.id) ?? null
          );
        });
      })
      .catch((cause) => {
        if (controller.signal.aborted) return;
        setResult({ key: requestKey, error: describeApiError(cause) });
      });

    return () => controller.abort();
  }, [authenticated, token, filters, requestKey]);

  const nodes = useMemo(() => graph?.nodes ?? [], [graph]);
  const edges = useMemo(() => graph?.edges ?? [], [graph]);
  const positions = useMemo(() => layoutNodes(nodes), [nodes]);

  const handleSelect = useCallback((node: NetworkGraphNode) => {
    setSelected(node);
    setPathMode(false);
  }, []);

  async function handleExpand() {
    if (!token) return;
    const targetId = selected?.id ?? nodes[0]?.id;
    if (!targetId) {
      setNotice("Seed or import transactions before expanding the graph.");
      return;
    }
    setExpanding(true);
    setActionError(null);
    try {
      const response = await expandNetworkNode(
        { accountId: targetId, limit: 200 },
        token,
      );
      setResult({ key: requestKey, data: response });
      setSelected(
        response.nodes.find((node) => node.id === targetId) ?? null,
      );
      setNotice(
        `Expanded neighbors for ${
          response.nodes.find((node) => node.id === targetId)?.accountNumber ??
          "the selected account"
        }.`,
      );
    } catch (cause) {
      setActionError(describeApiError(cause));
    } finally {
      setExpanding(false);
    }
  }

  async function handleRebuild() {
    if (!token) return;
    setRebuilding(true);
    setActionError(null);
    try {
      const response = await rebuildNetworkGraph(token);
      setNotice(
        `Projection ${response.status.toLowerCase()} · ${response.nodeCount} accounts · ${
          response.edgeCount
        } transfers.`,
      );
      setReloadKey((key) => key + 1);
    } catch (cause) {
      setActionError(describeApiError(cause));
    } finally {
      setRebuilding(false);
    }
  }

  function zoomBy(delta: number) {
    setZoom((current) =>
      Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, current + delta)),
    );
  }

  const scale = zoom / 100;

  return (
    <div className="mx-auto w-full max-w-7xl px-5 py-10 sm:px-8">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-eyebrow text-ink-muted">Network intelligence</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-ink">
            Money movement graph
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-muted">
            Inspect accounts and transfers as a connected network. Search for an
            account, highlight suspicious nodes, expand neighbors, or trace a
            path between two accounts.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="accent">{graph?.backend ?? "networkx"}</Badge>
          <Badge tone="neutral">{nodes.length} accounts</Badge>
          <Badge tone="neutral">{edges.length} transfers</Badge>
        </div>
      </header>

      {error ? (
        <Alert tone="error" className="mt-6">
          <AlertTitle>Could not load the network graph</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      {notice ? (
        <Alert tone="info" className="mt-6">
          <AlertTitle>Network updated</AlertTitle>
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      ) : null}

      <div className="mt-6 grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Card className="overflow-hidden">
          <CardHeader className="flex-row flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle>Projection</CardTitle>
              <p className="mt-1 text-sm text-ink-muted">
                {loading
                  ? "Loading accounts and transfers…"
                  : "Select a node to inspect risk, degree, and exposure."}
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                aria-label="Zoom out"
                onClick={() => zoomBy(-ZOOM_STEP)}
              >
                <ZoomOut aria-hidden="true" />
              </Button>
              <span
                className="w-14 text-center font-mono text-xs text-ink-muted"
                aria-live="polite"
              >
                {zoom}%
              </span>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                aria-label="Zoom in"
                onClick={() => zoomBy(ZOOM_STEP)}
              >
                <ZoomIn aria-hidden="true" />
              </Button>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            <svg
              role="img"
              aria-label="Network graph"
              width={GRAPH_WIDTH}
              height={GRAPH_HEIGHT}
              viewBox={`0 0 ${GRAPH_WIDTH} ${GRAPH_HEIGHT}`}
              className="h-auto w-full touch-none select-none bg-canvas-deep"
            >
              <defs>
                <marker
                  id="network-arrow"
                  viewBox="0 0 10 10"
                  refX="9"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--line-strong)" />
                </marker>
              </defs>
              <g
                transform={`translate(${GRAPH_WIDTH / 2} ${
                  GRAPH_HEIGHT / 2
                }) scale(${scale}) translate(${-GRAPH_WIDTH / 2} ${
                  -GRAPH_HEIGHT / 2
                })`}
              >
                {edges.map((edge) => {
                  const source = positions.get(edge.source);
                  const target = positions.get(edge.target);
                  if (!source || !target) return null;
                  const suspicious = numeric(edge.riskScore) >= SUSPICIOUS_RISK_SCORE;
                  return (
                    <line
                      key={edge.id}
                      x1={source.x}
                      y1={source.y}
                      x2={target.x}
                      y2={target.y}
                      stroke={
                        highlightSuspicious && (suspicious || edge.flagged)
                          ? "var(--crimson)"
                          : "var(--line-strong)"
                      }
                      strokeWidth={highlightSuspicious && edge.flagged ? 2.5 : 1.4}
                      strokeOpacity={
                        highlightSuspicious && !suspicious && !edge.flagged
                          ? 0.25
                          : 0.8
                      }
                      markerEnd="url(#network-arrow)"
                    />
                  );
                })}

                {nodes.map((node) => {
                  const position = positions.get(node.accountNumber);
                  if (!position) return null;
                  const suspicious =
                    numeric(node.riskScore) >= SUSPICIOUS_RISK_SCORE;
                  const dimmed = highlightSuspicious && !suspicious;
                  const isSelected = selected?.id === node.id;
                  return (
                    <g
                      key={node.id}
                      transform={`translate(${position.x} ${position.y})`}
                      opacity={dimmed ? 0.3 : 1}
                      className="cursor-pointer"
                      onClick={() => handleSelect(node)}
                    >
                      {isSelected ? (
                        <circle
                          r={30}
                          fill="none"
                          stroke="var(--accent)"
                          strokeWidth={2}
                          strokeDasharray="4 3"
                        />
                      ) : null}
                      <circle
                        r={22}
                        fill={
                          suspicious && highlightSuspicious
                            ? "var(--crimson)"
                            : "var(--surface)"
                        }
                        stroke={
                          suspicious
                            ? "var(--crimson)"
                            : isSelected
                              ? "var(--accent)"
                              : "var(--line-strong)"
                        }
                        strokeWidth={isSelected ? 3 : 2}
                      />
                      <text
                        y={4}
                        textAnchor="middle"
                        fontSize="11"
                        fontWeight="600"
                        fill={
                          suspicious && highlightSuspicious
                            ? "var(--ink-inverse)"
                            : "var(--ink)"
                        }
                      >
                        {shortAccount(node.accountNumber).slice(0, 12)}
                      </text>
                      <text
                        y={40}
                        textAnchor="middle"
                        fontSize="10"
                        fill="var(--ink-muted)"
                      >
                        {node.riskTier}
                      </text>
                    </g>
                  );
                })}

                {nodes.length === 0 && !loading ? (
                  <text
                    x={GRAPH_WIDTH / 2}
                    y={GRAPH_HEIGHT / 2}
                    textAnchor="middle"
                    fill="var(--ink-muted)"
                    fontSize="14"
                  >
                    No accounts in the current projection.
                  </text>
                ) : null}
              </g>
            </svg>
          </CardContent>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Controls</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="network-search">Search accounts</Label>
                <div className="relative">
                  <Search
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-muted"
                  />
                  <Input
                    id="network-search"
                    value={search}
                    placeholder="Search accounts"
                    className="pl-9"
                    onChange={(event) => setSearch(event.target.value)}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="network-risk">Risk tier</Label>
                <select
                  id="network-risk"
                  value={riskTier}
                  className="h-10 w-full rounded-lg border border-line-strong bg-surface px-3 text-sm text-ink shadow-sm focus-visible:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/25"
                  onChange={(event) => setRiskTier(event.target.value)}
                >
                  <option value="">All risk tiers</option>
                  {RISK_TIERS.map((tier) => (
                    <option key={tier} value={tier}>
                      {tier}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant={highlightSuspicious ? "primary" : "secondary"}
                  size="sm"
                  aria-pressed={highlightSuspicious}
                  onClick={() => setHighlightSuspicious((value) => !value)}
                >
                  <ShieldAlert aria-hidden="true" />
                  Highlight suspicious
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={expanding}
                  onClick={handleExpand}
                >
                  <Expand aria-hidden="true" />
                  {expanding ? "Expanding…" : "Expand neighbors"}
                </Button>
                <Button
                  type="button"
                  variant={pathMode ? "primary" : "secondary"}
                  size="sm"
                  aria-pressed={pathMode}
                  onClick={() => setPathMode((value) => !value)}
                >
                  <Route aria-hidden="true" />
                  Trace path
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={rebuilding}
                  onClick={handleRebuild}
                >
                  <RefreshCw aria-hidden="true" />
                  {rebuilding ? "Rebuilding…" : "Rebuild projection"}
                </Button>
              </div>

              {pathMode ? (
                <p className="rounded-lg border border-accent/25 bg-accent-soft px-3 py-2 text-xs leading-relaxed text-accent-ink">
                  Path mode: select a source account, then a destination account
                  to inspect the shortest money trail between them.
                </p>
              ) : null}
            </CardContent>
          </Card>

          {selected ? (
            <aside
              aria-label="Account details"
              className="rounded-xl border border-line bg-surface p-5 shadow-card"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-eyebrow text-ink-muted">Account</p>
                  <p className="mt-1 break-all font-mono text-sm font-semibold text-ink">
                    {selected.accountNumber}
                  </p>
                </div>
                <Badge tone={riskTone(selected.riskScore)}>
                  {selected.riskTier}
                </Badge>
              </div>

              <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
                <div>
                  <dt className="text-xs text-ink-muted">Account type</dt>
                  <dd className="mt-0.5 font-medium text-ink">
                    {selected.accountType}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-muted">Risk score</dt>
                  <dd className="mt-0.5 font-medium text-ink">
                    {numeric(selected.riskScore)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-muted">Degree</dt>
                  <dd className="mt-0.5 font-medium text-ink">
                    {selected.degree}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-muted">In / out degree</dt>
                  <dd className="mt-0.5 font-medium text-ink">
                    {selected.inDegree} / {selected.outDegree}
                  </dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-xs text-ink-muted">Data source</dt>
                  <dd className="mt-0.5 font-medium text-ink">
                    {selected.synthetic ? "Synthetic ledger" : "Imported dataset"}
                  </dd>
                </div>
              </dl>
            </aside>
          ) : (
            <Card>
              <CardHeader>
                <CardTitle>Accounts in view</CardTitle>
              </CardHeader>
              <CardContent>
                {nodes.length === 0 ? (
                  <p className="text-sm text-ink-muted">
                    No accounts match the current search or risk tier.
                  </p>
                ) : (
                  <ul className="space-y-1.5" aria-label="Accounts in view">
                    {nodes.slice(0, 12).map((node) => (
                      <li key={node.id}>
                        <button
                          type="button"
                          data-node-id={node.id}
                          aria-label={`Account ${node.accountNumber}`}
                          className="flex w-full items-center justify-between gap-2 rounded-lg border border-line px-3 py-2 text-left text-xs transition-colors hover:border-line-strong hover:bg-surface-muted"
                          onClick={() => handleSelect(node)}
                        >
                          <span className="truncate font-mono text-ink-soft">
                            {node.accountNumber}
                          </span>
                          <Badge tone={riskTone(node.riskScore)}>
                            {node.riskTier}
                          </Badge>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle>Largest transfers</CardTitle>
            </CardHeader>
            <CardContent>
              {edges.length === 0 ? (
                <p className="text-sm text-ink-muted">
                  No transfers in the current projection.
                </p>
              ) : (
                <ul className="space-y-2 text-xs">
                  {[...edges]
                    .sort(
                      (left, right) =>
                        numeric(right.amount) - numeric(left.amount),
                    )
                    .slice(0, 5)
                    .map((edge) => (
                      <li
                        key={edge.id}
                        className="flex items-center justify-between gap-2 border-b border-line pb-2 last:border-none last:pb-0"
                      >
                        <span className="truncate font-mono text-ink-soft">
                          {shortAccount(edge.senderAccountNumber)} →{" "}
                          {shortAccount(edge.receiverAccountNumber)}
                        </span>
                        <span className="shrink-0 font-medium text-ink">
                          {formatAmount(edge.amount, edge.currency)}
                        </span>
                      </li>
                    ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <p className="flex items-center gap-2 px-1 text-xs text-ink-muted">
            <Network aria-hidden="true" className="size-4" />
            Projection source: {graph?.backend ?? "networkx"} fallback store.
          </p>
        </div>
      </div>
    </div>
  );
}
