"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, Loader2 } from "lucide-react";
import { ApiError, describeApiError, register } from "@/lib/api";
import { saveSession } from "@/lib/session";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const USERNAME_PATTERN = /^[a-zA-Z0-9._-]+$/;

type LocalErrors = Record<string, string>;

function validate(values: {
  username: string;
  email: string;
  password: string;
  confirmPassword: string;
}): LocalErrors {
  const errors: LocalErrors = {};

  if (values.username.length < 3 || values.username.length > 64) {
    errors.username = "Username must be between 3 and 64 characters.";
  } else if (!USERNAME_PATTERN.test(values.username)) {
    errors.username = "Use letters, digits, '.', '_' or '-' only.";
  }

  if (!values.email) {
    errors.email = "Email is required.";
  } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) {
    errors.email = "Enter a valid email address.";
  }

  if (values.password.length < 8 || values.password.length > 128) {
    errors.password = "Password must be between 8 and 128 characters.";
  }

  if (values.confirmPassword !== values.password) {
    errors.confirmPassword = "Passwords do not match.";
  }

  return errors;
}

export function RegisterForm() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<LocalErrors>({});

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const data = new FormData(event.currentTarget);
    const values = {
      username: String(data.get("username") ?? "").trim(),
      fullName: String(data.get("fullName") ?? "").trim(),
      email: String(data.get("email") ?? "").trim(),
      password: String(data.get("password") ?? ""),
      confirmPassword: String(data.get("confirmPassword") ?? ""),
    };

    const localErrors = validate(values);
    if (Object.keys(localErrors).length > 0) {
      setFieldErrors(localErrors);
      setError("Check the highlighted fields and try again.");
      return;
    }

    setFieldErrors({});
    setPending(true);
    try {
      const session = await register({
        username: values.username,
        email: values.email,
        password: values.password,
        fullName: values.fullName || undefined,
      });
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
      <p className="text-eyebrow text-accent">New investigator</p>
      <h1 className="mt-3 text-3xl font-semibold tracking-tight text-ink">
        Open a workspace
      </h1>
      <p className="mt-2 text-sm leading-relaxed text-ink-muted">
        Create an account to explore the synthetic layering and circular-flow
        scenario.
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

        <div className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="username">Username</Label>
            <Input
              id="username"
              name="username"
              autoComplete="username"
              placeholder="j.doe"
              aria-invalid={Boolean(fieldErrors.username)}
              aria-describedby={fieldErrors.username ? "username-error" : undefined}
              required
            />
            {fieldErrors.username && (
              <p id="username-error" className="text-xs text-crimson">
                {fieldErrors.username}
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="fullName">
              Full name <span className="text-ink-muted">(optional)</span>
            </Label>
            <Input
              id="fullName"
              name="fullName"
              autoComplete="name"
              placeholder="Jane Doe"
            />
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="email">Work email</Label>
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            placeholder="jane@agency.gov"
            aria-invalid={Boolean(fieldErrors.email)}
            aria-describedby={fieldErrors.email ? "email-error" : undefined}
            required
          />
          {fieldErrors.email && (
            <p id="email-error" className="text-xs text-crimson">
              {fieldErrors.email}
            </p>
          )}
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="password">Password</Label>
            <Input
              id="password"
              name="password"
              type="password"
              autoComplete="new-password"
              placeholder="At least 8 characters"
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

          <div className="space-y-2">
            <Label htmlFor="confirmPassword">Confirm password</Label>
            <Input
              id="confirmPassword"
              name="confirmPassword"
              type="password"
              autoComplete="new-password"
              placeholder="Repeat password"
              aria-invalid={Boolean(fieldErrors.confirmPassword)}
              aria-describedby={
                fieldErrors.confirmPassword ? "confirmPassword-error" : undefined
              }
              required
            />
            {fieldErrors.confirmPassword && (
              <p id="confirmPassword-error" className="text-xs text-crimson">
                {fieldErrors.confirmPassword}
              </p>
            )}
          </div>
        </div>

        <Button type="submit" className="w-full" disabled={pending}>
          {pending && <Loader2 aria-hidden="true" className="animate-spin" />}
          {pending ? "Creating account…" : "Create account"}
        </Button>

        <p className="text-xs leading-relaxed text-ink-muted">
          By continuing you confirm this workspace uses synthetic data only. Do
          not enter real customer records.
        </p>
      </form>

      <p className="mt-6 text-sm text-ink-muted">
        Already have an account?{" "}
        <Link
          href="/login"
          className="font-medium text-accent underline-offset-4 hover:underline"
        >
          Sign in
        </Link>
      </p>
    </div>
  );
}
