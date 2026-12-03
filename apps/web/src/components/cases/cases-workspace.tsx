"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { FolderKanban, Plus } from "lucide-react";
import {
  createCase,
  describeApiError,
  getCases,
  type CaseResponse,
} from "@/lib/api";
import { clearSession, isSessionExpired, loadSession } from "@/lib/session";
import { riskTone } from "@/lib/transactions";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const subscribeToNothing = () => () => {};

export function CasesWorkspace() {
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

  const [cases, setCases] = useState<CaseResponse[]>([]);
  const [statusFilter, setStatusFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState("HIGH");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!mounted) return;
    if (!token) {
      clearSession();
      router.replace("/login");
    }
  }, [mounted, token, router]);

  useEffect(() => {
    if (!token) return;
    let active = true;
    getCases(token, { status: statusFilter || undefined, size: 50 })
      .then((page) => {
        if (active) {
          setCases(page.content);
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
  }, [token, statusFilter]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!token || !title.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      const created = await createCase(
        {
          title: title.trim(),
          description: description.trim() || undefined,
          priority,
        },
        token,
      );
      setCases((prev) => [created, ...prev]);
      setTitle("");
      setDescription("");
      setShowCreate(false);
    } catch (err) {
      setError(describeApiError(err));
    } finally {
      setSubmitting(false);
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
          <p className="text-eyebrow text-ink-muted">Investigation Workspace</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">
            Cases &amp; Evidence Management
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            Track multi-stage fraud investigations from triage through resolution with immutable
            timelines and attached transaction trails.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-9 rounded-lg border border-line bg-surface px-3 text-sm text-ink"
          >
            <option value="">All statuses</option>
            <option value="OPEN">OPEN</option>
            <option value="UNDER_REVIEW">UNDER_REVIEW</option>
            <option value="ESCALATED">ESCALATED</option>
            <option value="RESOLVED">RESOLVED</option>
            <option value="CLOSED">CLOSED</option>
          </select>
          {canEdit && (
            <Button size="sm" onClick={() => setShowCreate((prev) => !prev)}>
              <Plus className="size-4" aria-hidden="true" />
              New case
            </Button>
          )}
        </div>
      </div>

      {error && (
        <Alert tone="error">
          <AlertTitle>Case error</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {showCreate && canEdit && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Create Investigation Case</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={(e) => void handleCreate(e)} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="case-title">Title</Label>
                  <Input
                    id="case-title"
                    placeholder="Case title"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="case-priority">Priority</Label>
                  <select
                    id="case-priority"
                    value={priority}
                    onChange={(e) => setPriority(e.target.value)}
                    className="h-10 w-full rounded-lg border border-line bg-surface px-3 text-sm text-ink"
                  >
                    <option value="LOW">LOW</option>
                    <option value="MEDIUM">MEDIUM</option>
                    <option value="HIGH">HIGH</option>
                    <option value="CRITICAL">CRITICAL</option>
                  </select>
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="case-description">Summary / Description</Label>
                <Input
                  id="case-description"
                  placeholder="Investigation summary"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>
              <div className="flex items-center gap-2">
                <Button type="submit" size="sm" disabled={submitting}>
                  {submitting ? "Creating..." : "Create"}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setShowCreate(false)}
                >
                  Cancel
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="flex flex-row items-center gap-2">
          <FolderKanban className="size-4 text-accent" aria-hidden="true" />
          <CardTitle className="text-base">Active &amp; Archived Cases ({cases.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {cases.length === 0 ? (
            <p className="py-10 text-center text-sm text-ink-muted">
              {loading ? "Loading cases..." : "No investigation cases found."}
            </p>
          ) : (
            <div className="divide-y divide-line">
              {cases.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-4 py-4"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs text-ink-muted">
                        {item.caseNumber ?? item.id}
                      </span>
                      <Badge tone={riskTone(item.priority)}>{item.priority}</Badge>
                      <Badge tone="accent">{item.status}</Badge>
                    </div>
                    <Link
                      href={`/cases/${item.id}`}
                      className="block text-base font-medium text-ink hover:text-accent"
                    >
                      {item.title}
                    </Link>
                    {item.description && (
                      <p className="text-xs text-ink-muted">{item.description}</p>
                    )}
                  </div>
                  <Button asChild variant="secondary" size="sm">
                    <Link href={`/cases/${item.id}`}>Open case</Link>
                  </Button>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
