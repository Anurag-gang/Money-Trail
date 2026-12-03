"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { Download, FileSpreadsheet, ShieldCheck } from "lucide-react";
import {
  describeApiError,
  downloadReportExport,
  getAuditLogs,
  type AuditLogItem,
} from "@/lib/api";
import { clearSession, isSessionExpired, loadSession } from "@/lib/session";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

const subscribeToNothing = () => () => {};

const REPORT_CATEGORIES = [
  {
    id: "fraud_detection",
    title: "Fraud Detection",
    description: "Explainable risk scores, triggered rule patterns, and alert severities.",
    adminOnly: false,
  },
  {
    id: "account_risk",
    title: "Account Risk",
    description: "Account risk tiers, cumulative scores, and synthetic/research markers.",
    adminOnly: false,
  },
  {
    id: "investigations",
    title: "Investigations",
    description: "Case lifecycle status, priority, findings, and investigator ownership.",
    adminOnly: false,
  },
  {
    id: "transaction_trails",
    title: "Transaction Trail",
    description: "Chronological ledger transfers with sender/receiver counterparties.",
    adminOnly: false,
  },
  {
    id: "detection_performance",
    title: "Detection Performance",
    description: "Model version precision, recall, F1, false positive rate, and splits.",
    adminOnly: false,
  },
  {
    id: "audit_logs",
    title: "Audit Log",
    description: "Immutable platform audit trail of auth, rule changes, cases, and exports.",
    adminOnly: true,
  },
] as const;

export function ReportsWorkspace() {
  const router = useRouter();
  const mounted = useSyncExternalStore(
    subscribeToNothing,
    () => true,
    () => false,
  );
  const session = mounted ? loadSession() : null;
  const token = session && !isSessionExpired(session) ? session.accessToken : null;
  const role = session?.user.role.toUpperCase() ?? "ANALYST";
  const canViewAudit = role === "ADMIN" || role === "INVESTIGATOR";
  const isAdmin = role === "ADMIN";

  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [actionFilter, setActionFilter] = useState("");
  const [downloading, setDownloading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!mounted) return;
    if (!token) {
      clearSession();
      router.replace("/login");
    }
  }, [mounted, token, router]);

  const loadAudit = useCallback(async () => {
    if (!token || !canViewAudit) return;
    try {
      const page = await getAuditLogs(token, {
        action: actionFilter.trim() || undefined,
        size: 25,
      });
      setAuditLogs(page.content);
    } catch (err) {
      setError(describeApiError(err));
    }
  }, [token, canViewAudit, actionFilter]);

  useEffect(() => {
    if (!token || !canViewAudit) return;
    let active = true;
    getAuditLogs(token, {
      action: actionFilter.trim() || undefined,
      size: 25,
    })
      .then((page) => {
        if (active) setAuditLogs(page.content);
      })
      .catch((err) => {
        if (active) setError(describeApiError(err));
      });
    return () => {
      active = false;
    };
  }, [token, canViewAudit, actionFilter]);

  async function handleExport(category: string, format: "csv" | "pdf") {
    if (!token) return;
    setDownloading(`${category}:${format}`);
    setError(null);
    try {
      const blob = await downloadReportExport(category, format, token);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${category}.${format}`;
      anchor.click();
      URL.revokeObjectURL(url);
      if (canViewAudit) {
        void loadAudit();
      }
    } catch (err) {
      setError(describeApiError(err));
    } finally {
      setDownloading(null);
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
      <div className="border-b border-line pb-5">
        <p className="text-eyebrow text-ink-muted">Reporting &amp; Governance</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">
          Intelligence Reports &amp; Immutable Audit Log
        </h1>
        <p className="mt-1 text-sm text-ink-muted">
          Export reproducible PDF and CSV-injection-safe CSV reports across all 6 platform
          categories. Every export is logged to the append-only audit trail.
        </p>
      </div>

      {error && (
        <Alert tone="error">
          <AlertTitle>Export error</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {REPORT_CATEGORIES.map((cat) => {
          const disabled = cat.adminOnly && !isAdmin;
          return (
            <Card key={cat.id}>
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <FileSpreadsheet className="size-4 text-accent" aria-hidden="true" />
                    {cat.title}
                  </CardTitle>
                  {cat.adminOnly && <Badge tone="neutral">Admin</Badge>}
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="text-xs text-ink-muted">{cat.description}</p>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={disabled || downloading === `${cat.id}:csv`}
                    onClick={() => void handleExport(cat.id, "csv")}
                  >
                    <Download className="size-3.5" aria-hidden="true" />
                    CSV
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={disabled || downloading === `${cat.id}:pdf`}
                    onClick={() => void handleExport(cat.id, "pdf")}
                  >
                    <Download className="size-3.5" aria-hidden="true" />
                    PDF
                  </Button>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {canViewAudit && (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <ShieldCheck className="size-4 text-accent" aria-hidden="true" />
              <CardTitle className="text-base">Immutable Audit Log</CardTitle>
            </div>
            <Input
              aria-label="Filter audit logs by action"
              placeholder="Filter action (e.g. REPORT_EXPORTED)"
              className="h-9 w-64 text-xs"
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
            />
          </CardHeader>
          <CardContent>
            {auditLogs.length === 0 ? (
              <p className="py-8 text-center text-sm text-ink-muted">
                No audit entries matched the current filter.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-line uppercase tracking-wider text-ink-muted">
                      <th className="py-2 pr-4">Timestamp</th>
                      <th className="py-2 pr-4">Actor</th>
                      <th className="py-2 pr-4">Action</th>
                      <th className="py-2 pr-4">Resource</th>
                      <th className="py-2">Outcome</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {auditLogs.map((entry) => (
                      <tr key={entry.id}>
                        <td className="py-2 pr-4 font-mono text-ink-muted">
                          {new Date(entry.createdAt).toLocaleString()}
                        </td>
                        <td className="py-2 pr-4 font-medium text-ink">
                          {entry.actorUsername ?? "system"} ({entry.actorRole ?? "-"})
                        </td>
                        <td className="py-2 pr-4 font-mono text-ink">{entry.action}</td>
                        <td className="py-2 pr-4 font-mono text-ink-soft">
                          {entry.resourceType}:{entry.resourceId ?? "-"}
                        </td>
                        <td className="py-2">
                          <Badge tone={entry.outcome === "SUCCESS" ? "success" : "crimson"}>
                            {entry.outcome}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
