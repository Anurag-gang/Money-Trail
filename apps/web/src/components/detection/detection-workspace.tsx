"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { Cpu, RefreshCw, ShieldAlert, Sliders } from "lucide-react";
import {
  describeApiError,
  getDetectionMetrics,
  getDetectionResults,
  getDetectionRules,
  trainDetectionModel,
  updateDetectionRule,
  type DetectionMetricsResponse,
  type DetectionResultItem,
  type DetectionRuleItem,
} from "@/lib/api";
import { clearSession, isSessionExpired, loadSession } from "@/lib/session";
import { riskTone, shortAccount } from "@/lib/transactions";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const subscribeToNothing = () => () => {};

function extractThreshold(rule: DetectionRuleItem): string {
  const cfg = rule.thresholdConfig ?? {};
  if (typeof cfg.threshold === "number") return String(cfg.threshold);
  if (typeof cfg.min_absolute_amount === "number") return String(cfg.min_absolute_amount);
  if (typeof cfg.reporting_threshold === "number") return String(cfg.reporting_threshold);
  if (typeof cfg.max_tx_per_window === "number") return String(cfg.max_tx_per_window);
  if (typeof cfg.spike_amount === "number") return String(cfg.spike_amount);
  return String(rule.weight ?? 10);
}

export function DetectionWorkspace() {
  const router = useRouter();
  const mounted = useSyncExternalStore(
    subscribeToNothing,
    () => true,
    () => false,
  );
  const session = mounted ? loadSession() : null;
  const token = session && !isSessionExpired(session) ? session.accessToken : null;
  const isAdmin = session?.user.role.toUpperCase() === "ADMIN";

  const [metrics, setMetrics] = useState<DetectionMetricsResponse | null>(null);
  const [results, setResults] = useState<DetectionResultItem[]>([]);
  const [rules, setRules] = useState<DetectionRuleItem[]>([]);
  const [thresholds, setThresholds] = useState<Record<string, string>>({});
  const [severityFilter, setSeverityFilter] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [training, setTraining] = useState(false);
  const [savingRuleId, setSavingRuleId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!mounted) return;
    if (!token) {
      clearSession();
      router.replace("/login");
    }
  }, [mounted, token, router]);

  const loadAll = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const [m, resPage, rList] = await Promise.all([
        getDetectionMetrics(token),
        getDetectionResults(token, { severity: severityFilter || undefined, size: 25 }),
        getDetectionRules(token),
      ]);
      setMetrics(m);
      setResults(resPage.content);
      setRules(rList);
      const initialThresholds: Record<string, string> = {};
      for (const rule of rList) {
        initialThresholds[rule.id] = extractThreshold(rule);
      }
      setThresholds(initialThresholds);
    } catch (err) {
      setError(describeApiError(err));
    } finally {
      setLoading(false);
    }
  }, [token, severityFilter]);

  useEffect(() => {
    if (!token) return;
    let active = true;
    Promise.all([
      getDetectionMetrics(token),
      getDetectionResults(token, { severity: severityFilter || undefined, size: 25 }),
      getDetectionRules(token),
    ])
      .then(([m, resPage, rList]) => {
        if (!active) return;
        setMetrics(m);
        setResults(resPage.content);
        setRules(rList);
        const initialThresholds: Record<string, string> = {};
        for (const rule of rList) {
          initialThresholds[rule.id] = extractThreshold(rule);
        }
        setThresholds(initialThresholds);
        setError(null);
      })
      .catch((err) => {
        if (active) setError(describeApiError(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token, severityFilter]);

  async function handleTrain() {
    if (!token || !isAdmin) return;
    setTraining(true);
    setError(null);
    setNotice(null);
    try {
      const trained = await trainDetectionModel(token);
      setNotice(`Trained hybrid model ${trained.versionTag} (${trained.modelType}).`);
      await loadAll();
    } catch (err) {
      setError(describeApiError(err));
    } finally {
      setTraining(false);
    }
  }

  async function handleSaveRule(rule: DetectionRuleItem) {
    if (!token || !isAdmin) return;
    const raw = thresholds[rule.id] ?? "";
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < 0) {
      setError("Rule threshold must be a non-negative number.");
      return;
    }
    setSavingRuleId(rule.id);
    setError(null);
    setNotice(null);
    try {
      const updated = await updateDetectionRule(
        rule.id,
        { threshold: parsed, isEnabled: rule.isEnabled },
        token,
      );
      setRules((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      setNotice(`Updated rule ${updated.ruleCode} (v${updated.version}).`);
    } catch (err) {
      setError(describeApiError(err));
    } finally {
      setSavingRuleId(null);
    }
  }

  async function handleToggleRule(rule: DetectionRuleItem) {
    if (!token || !isAdmin) return;
    setSavingRuleId(rule.id);
    setError(null);
    try {
      const updated = await updateDetectionRule(
        rule.id,
        { isEnabled: !rule.isEnabled },
        token,
      );
      setRules((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    } catch (err) {
      setError(describeApiError(err));
    } finally {
      setSavingRuleId(null);
    }
  }

  if (!mounted || !token) {
    return (
      <div className="mx-auto max-w-6xl px-5 py-16 text-sm text-ink-muted sm:px-8">
        Checking workspace session...
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 px-5 py-10 sm:px-8">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-line pb-5">
        <div>
          <p className="text-eyebrow text-ink-muted">Hybrid Fraud Detection</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">
            Detection Engine &amp; Model Evaluation
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            Combines 10 deterministic behavioral rules, Isolation Forest anomaly scoring, XGBoost
            probability, and graph indicators. Synthetic indicators never establish criminal conduct.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => void loadAll()} disabled={loading}>
            <RefreshCw className="size-4" aria-hidden="true" />
            Refresh
          </Button>
          {isAdmin && (
            <Button size="sm" onClick={() => void handleTrain()} disabled={training}>
              <Cpu className="size-4" aria-hidden="true" />
              {training ? "Training..." : "Train hybrid model"}
            </Button>
          )}
        </div>
      </div>

      {error && (
        <Alert tone="error">
          <AlertTitle>Detection error</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {notice && (
        <Alert tone="success">
          <AlertTitle>Updated</AlertTitle>
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      )}

      {metrics && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-xs font-medium uppercase tracking-wider text-ink-muted">
                Precision
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="font-mono text-2xl font-semibold text-ink">
                {(metrics.precision * 100).toFixed(1)}%
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-xs font-medium uppercase tracking-wider text-ink-muted">
                Recall
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="font-mono text-2xl font-semibold text-ink">
                {(metrics.recall * 100).toFixed(1)}%
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-xs font-medium uppercase tracking-wider text-ink-muted">
                F1 Score
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="font-mono text-2xl font-semibold text-ink">
                {(metrics.f1 * 100).toFixed(1)}%
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-xs font-medium uppercase tracking-wider text-ink-muted">
                False Positive Rate
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="font-mono text-2xl font-semibold text-ink">
                {(metrics.falsePositiveRate * 100).toFixed(2)}%
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-xs font-medium uppercase tracking-wider text-ink-muted">
                Confusion Matrix
              </CardTitle>
            </CardHeader>
            <CardContent className="font-mono text-xs text-ink-soft">
              <div>TP: {metrics.confusionMatrix.truePositives} | FP: {metrics.confusionMatrix.falsePositives}</div>
              <div>FN: {metrics.confusionMatrix.falseNegatives} | TN: {metrics.confusionMatrix.trueNegatives}</div>
            </CardContent>
          </Card>
        </div>
      )}

      {metrics && (
        <Card>
          <CardContent className="flex flex-wrap items-center justify-between gap-4 py-4 text-xs text-ink-soft">
            <div>
              Active Model: <span className="font-mono font-semibold text-ink">{metrics.versionTag}</span>{" "}
              ({metrics.modelType})
            </div>
            <div>
              Split Strategy:{" "}
              <span className="font-mono text-ink">
                {String(metrics.splitMetadata?.splitStrategy ?? "chronological_entity_grouped")}
              </span>
            </div>
            <div>
              Evaluated: <span className="font-mono text-ink">{metrics.totalEvaluated}</span> | Flagged:{" "}
              <span className="font-mono text-ink">{metrics.flaggedCount}</span>
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldAlert className="size-4 text-accent" aria-hidden="true" />
            <CardTitle className="text-base">Explainable Detection Results</CardTitle>
          </div>
          <div className="flex items-center gap-2">
            <Label htmlFor="severity-filter" className="text-xs text-ink-muted">
              Severity
            </Label>
            <select
              id="severity-filter"
              value={severityFilter}
              onChange={(e) => setSeverityFilter(e.target.value)}
              className="h-9 rounded-lg border border-line bg-surface px-2.5 text-sm text-ink"
            >
              <option value="">All severities</option>
              <option value="CRITICAL">CRITICAL</option>
              <option value="HIGH">HIGH</option>
              <option value="MEDIUM">MEDIUM</option>
              <option value="LOW">LOW</option>
            </select>
          </div>
        </CardHeader>
        <CardContent>
          {results.length === 0 ? (
            <p className="py-8 text-center text-sm text-ink-muted">
              {loading ? "Loading detection results..." : "No detection results recorded yet."}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-line text-xs uppercase tracking-wider text-ink-muted">
                    <th className="py-2 pr-4">Account</th>
                    <th className="py-2 pr-4">Severity</th>
                    <th className="py-2 pr-4">Risk Score</th>
                    <th className="py-2 pr-4">Triggered Rules</th>
                    <th className="py-2 pr-4">Sub-scores (R/A/ML/G)</th>
                    <th className="py-2">Latency</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {results.map((item) => (
                    <tr key={item.id}>
                      <td className="py-2.5 pr-4 font-mono text-xs text-ink">
                        {shortAccount(item.accountNumber)}
                        {item.isSynthetic && (
                          <Badge tone="neutral" className="ml-2">
                            Synthetic
                          </Badge>
                        )}
                      </td>
                      <td className="py-2.5 pr-4">
                        <Badge tone={riskTone(item.severity)}>{item.severity}</Badge>
                      </td>
                      <td className="py-2.5 pr-4 font-mono font-medium text-ink">
                        {Number(item.riskScore).toFixed(2)}
                      </td>
                      <td className="py-2.5 pr-4">
                        <div className="flex flex-wrap gap-1">
                          {(item.triggeredRules ?? []).length === 0 ? (
                            <span className="text-xs text-ink-muted">Baseline</span>
                          ) : (
                            item.triggeredRules.map((code) => (
                              <Badge key={code} tone="accent">
                                {code}
                              </Badge>
                            ))
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 pr-4 font-mono text-xs text-ink-soft">
                        {Number(item.ruleScore).toFixed(0)} / {Number(item.anomalyScore).toFixed(0)} /{" "}
                        {(Number(item.mlProbability) * 100).toFixed(0)}% /{" "}
                        {Number(item.graphScore).toFixed(0)}
                      </td>
                      <td className="py-2.5 font-mono text-xs text-ink-muted">
                        {item.latencyMs}ms
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center gap-2">
          <Sliders className="size-4 text-accent" aria-hidden="true" />
          <CardTitle className="text-base">Detection Rules ({rules.length})</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {rules.map((rule) => (
            <div
              key={rule.id}
              className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-line bg-surface-muted/40 p-4"
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-semibold text-ink">{rule.ruleCode}</span>
                  <Badge tone={riskTone(rule.severity)}>{rule.severity}</Badge>
                  <Badge tone="neutral">{rule.patternCategory}</Badge>
                </div>
                <p className="text-sm font-medium text-ink">{rule.name}</p>
                <p className="text-xs text-ink-muted">{rule.description}</p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Label htmlFor={`threshold-${rule.id}`} className="text-xs text-ink-muted">
                  Threshold
                </Label>
                <Input
                  id={`threshold-${rule.id}`}
                  type="number"
                  min={0}
                  step="any"
                  className="h-9 w-28 font-mono text-xs"
                  value={thresholds[rule.id] ?? ""}
                  disabled={!isAdmin}
                  onChange={(e) =>
                    setThresholds((prev) => ({ ...prev, [rule.id]: e.target.value }))
                  }
                />
                {isAdmin && (
                  <>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={savingRuleId === rule.id}
                      onClick={() => void handleToggleRule(rule)}
                    >
                      {rule.isEnabled ? "Enabled" : "Disabled"}
                    </Button>
                    <Button
                      size="sm"
                      disabled={savingRuleId === rule.id}
                      onClick={() => void handleSaveRule(rule)}
                    >
                      Save
                    </Button>
                  </>
                )}
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
