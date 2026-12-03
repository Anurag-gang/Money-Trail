"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, Loader2 } from "lucide-react";
import { ApiError, describeApiError, login } from "@/lib/api";
import { saveSession } from "@/lib/session";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function LoginForm() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setFieldErrors({});

    const data = new FormData(event.currentTarget);
    const usernameOrEmail = String(data.get("usernameOrEmail") ?? "").trim();
    const password = String(data.get("password") ?? "");

    if (!usernameOrEmail || !password) {
      setError("Enter your username or email and password.");
      return;
    }

    setPending(true);
    try {
      const session = await login({ usernameOrEmail, password });
      saveSession(session);
      router.push("/dashboard");
      router.refresh();
    } catch (caught) {
      if (caught instanceof ApiError) {
        setFieldErrors(caught.fieldErrors);
      }
      setError(describeApiError(caught));
    } finally {
      setPending(false);
    }
  }

  return (
    <div>
      <p className="text-eyebrow text-accent">Welcome back</p>
      <h1 className="mt-3 text-3xl font-semibold tracking-tight text-ink">
        Sign in to the trail
      </h1>
      <p className="mt-2 text-sm leading-relaxed text-ink-muted">
        Use your investigator or analyst credentials to open the workspace.
      </p>

      <form
        onSubmit={handleSubmit}
        noValidate
        aria-busy={pending}
        className="mt-8 space-y-5"
      >
        {error && (
          <Alert tone="error">
            <AlertCircle aria-hidden="true" />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        <div className="space-y-2">
          <Label htmlFor="usernameOrEmail">Username or email</Label>
          <Input
            id="usernameOrEmail"
            name="usernameOrEmail"
            type="text"
            autoComplete="username"
            placeholder="investigator"
            aria-invalid={Boolean(fieldErrors.usernameOrEmail)}
            aria-describedby={
              fieldErrors.usernameOrEmail ? "usernameOrEmail-error" : undefined
            }
            required
          />
          {fieldErrors.usernameOrEmail && (
            <p id="usernameOrEmail-error" className="text-xs text-crimson">
              {fieldErrors.usernameOrEmail}
            </p>
          )}
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label htmlFor="password">Password</Label>
            <span className="text-xs text-ink-muted">Minimum 8 characters</span>
          </div>
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            placeholder="••••••••"
            aria-invalid={Boolean(fieldErrors.password)}
            aria-describedby={fieldErrors.password ? "password-error" : undefined}
            required
          />
          {fieldErrors.password && (
            <p id="password-error" className="text-xs text-crimson">
              {fieldErrors.password}
            </p>
          )}
        </div>

        <Button type="submit" className="w-full" disabled={pending}>
          {pending && <Loader2 aria-hidden="true" className="animate-spin" />}
          {pending ? "Signing in…" : "Sign in"}
        </Button>
      </form>

      <p className="mt-6 text-sm text-ink-muted">
        New to MONEY TRAIL?{" "}
        <Link
          href="/register"
          className="font-medium text-accent underline-offset-4 hover:underline"
        >
          Create an account
        </Link>
      </p>
    </div>
  );
}
