"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Clock, FileText, Link2 } from "lucide-react";
import {
  addCaseNote,
  describeApiError,
  getCaseDetail,
  updateCaseStatus,
  type CaseDetailResponse,
} from "@/lib/api";
import { clearSession, isSessionExpired, loadSession } from "@/lib/session";
import { formatAmount, riskTone } from "@/lib/transactions";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const subscribeToNothing = () => () => {};

const NEXT_STATUSES: Record<string, string[]> = {
  OPEN: ["UNDER_REVIEW"],
  UNDER_REVIEW: ["ESCALATED", "RESOLVED"],
  ESCALATED: ["UNDER_REVIEW", "RESOLVED"],
  RESOLVED: ["CLOSED", "UNDER_REVIEW"],
  CLOSED: [],
};

export function CaseDetailWorkspace({ caseId }: { caseId: string }) {
  const router = useRouter();
  const mounted = useSyncExternalStore(
    subscribeToNothing,
    () => true,
    () => false,
  );
  const session = mounted ? loadSession() : null;
  const token = session && !isSessionExpired(session) ? session.accessToken : null;
  const canEdit =
    session?.user.role.toUpperCase() === "ADMIN" ||
    session?.user.role.toUpperCase() === "INVESTIGATOR";

  const [detail, setDetail] = useState<CaseDetailResponse | null>(null);
  const [noteText, setNoteText] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!mounted) return;
    if (!token) {
      clearSession();
      router.replace("/login");
    }
  }, [mounted, token, router]);

  const loadDetail = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const data = await getCaseDetail(caseId, token);
      setDetail(data);
    } catch (err) {
      setError(describeApiError(err));
    } finally {
      setLoading(false);
    }
  }, [caseId, token]);

  useEffect(() => {
    if (!token) return;
    let active = true;
    getCaseDetail(caseId, token)
      .then((data) => {
        if (active) {
          setDetail(data);
          setError(null);
        }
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
  }, [caseId, token]);

  async function handleTransition(nextStatus: string) {
    if (!token || !canEdit) return;
    setSaving(true);
    setError(null);
    try {
      await updateCaseStatus(caseId, { status: nextStatus }, token);
      await loadDetail();
    } catch (err) {
      setError(describeApiError(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleAddNote(e: React.FormEvent) {
    e.preventDefault();
    if (!token || !canEdit || !noteText.trim()) return;
    setSaving(true);
    setError(null);
    try {
      await addCaseNote(caseId, { content: noteText.trim() }, token);
      setNoteText("");
      await loadDetail();
    } catch (err) {
      setError(describeApiError(err));
    } finally {
      setSaving(false);
    }
  }

  if (!mounted || !token) {
    return (
      <div className="mx-auto max-w-6xl px-5 py-16 text-sm text-ink-muted sm:px-8">
        Checking workspace session...
      </div>
    );
  }

  if (loading && !detail) {
    return (
      <div className="mx-auto max-w-6xl px-5 py-16 text-sm text-ink-muted sm:px-8">
        Loading case dossier...
      </div>
    );
  }

  const allowedNext = detail ? NEXT_STATUSES[detail.status] ?? [] : [];

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 px-5 py-10 sm:px-8">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-line pb-5">
        <div className="space-y-1">
          <Link
            href="/cases"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-muted hover:text-ink"
          >
            <ArrowLeft className="size-3.5" aria-hidden="true" />
            Back to cases
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs text-ink-muted">
              {detail?.caseNumber ?? caseId}
            </span>
            {detail && <Badge tone={riskTone(detail.priority)}>{detail.priority}</Badge>}
            {detail && <Badge tone="accent">{detail.status}</Badge>}
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">
            {detail?.title ?? "Investigation Case"}
          </h1>
          {detail?.description && (
            <p className="text-sm text-ink-muted">{detail.description}</p>
          )}
        </div>

        {canEdit && allowedNext.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {allowedNext.map((nextStatus) => (
              <Button
                key={nextStatus}
                size="sm"
                variant="secondary"
                disabled={saving}
                onClick={() => void handleTransition(nextStatus)}
              >
                Move to {nextStatus}
              </Button>
            ))}
          </div>
        )}
      </div>

      {error && (
        <Alert tone="error">
          <AlertTitle>Case error</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {detail && (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-6 lg:col-span-2">
            <Card>
              <CardHeader className="flex flex-row items-center gap-2">
                <FileText className="size-4 text-accent" aria-hidden="true" />
                <CardTitle className="text-base">Investigation Notes ({detail.notes.length})</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {canEdit && (
                  <form onSubmit={(e) => void handleAddNote(e)} className="flex flex-wrap gap-2">
                    <div className="min-w-0 flex-1">
                      <Label htmlFor="case-note-input" className="sr-only">
                        Investigation Note
                      </Label>
                      <Input
                        id="case-note-input"
                        placeholder="Add investigation note..."
                        value={noteText}
                        onChange={(e) => setNoteText(e.target.value)}
                      />
                    </div>
                    <Button type="submit" size="sm" disabled={saving || !noteText.trim()}>
                      Add note
                    </Button>
                  </form>
                )}

                {detail.notes.length === 0 ? (
                  <p className="text-sm text-ink-muted">No notes added yet.</p>
                ) : (
                  <div className="space-y-3">
                    {detail.notes.map((n) => (
                      <div key={n.id} className="rounded-lg border border-line bg-surface-muted/40 p-3">
                        <div className="flex items-center justify-between text-xs text-ink-muted">
                          <span className="font-medium text-ink">{n.authorUsername}</span>
                          <span>{new Date(n.createdAt).toLocaleString()}</span>
                        </div>
                        <p className="mt-1 text-sm text-ink">{n.content}</p>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center gap-2">
                <Link2 className="size-4 text-accent" aria-hidden="true" />
                <CardTitle className="text-base">
                  Attached Evidence ({detail.accounts.length} accounts, {detail.transactions.length} transactions)
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {detail.accounts.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-medium uppercase tracking-wider text-ink-muted">
                      Subject Accounts
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {detail.accounts.map((a) => (
                        <Badge key={a.id} tone={riskTone(a.riskTier)}>
                          {a.accountNumber} ({a.riskTier})
                        </Badge>
                      ))}
                    </div>
                  </div>
                )}

                {detail.transactions.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-medium uppercase tracking-wider text-ink-muted">
                      Linked Transactions
                    </p>
                    <div className="divide-y divide-line text-xs">
                      {detail.transactions.map((t) => (
                        <div key={t.id} className="flex items-center justify-between py-2">
                          <span className="font-mono text-ink">
                            {t.senderAccountNumber} → {t.receiverAccountNumber}
                          </span>
                          <span className="font-mono font-medium text-ink">
                            {formatAmount(t.amount, t.currency)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {detail.accounts.length === 0 && detail.transactions.length === 0 && (
                  <p className="text-sm text-ink-muted">
                    No accounts or transactions attached yet. Attach evidence from /investigations/trace.
                  </p>
                )}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader className="flex flex-row items-center gap-2">
              <Clock className="size-4 text-accent" aria-hidden="true" />
              <CardTitle className="text-base">Timeline &amp; Events</CardTitle>
            </CardHeader>
            <CardContent>
              {detail.events.length === 0 ? (
                <p className="text-sm text-ink-muted">No timeline events recorded.</p>
              ) : (
                <ol className="space-y-3">
                  {detail.events.map((ev) => (
                    <li key={ev.id} className="border-l-2 border-accent/40 pl-3 text-xs">
                      <p className="font-mono font-semibold text-ink">{ev.eventType}</p>
                      <p className="text-ink-muted">{new Date(ev.createdAt).toLocaleString()}</p>
                    </li>
                  ))}
                </ol>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
