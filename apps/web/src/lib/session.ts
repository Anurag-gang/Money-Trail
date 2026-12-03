import type { AuthSession } from "@/lib/api";

const STORAGE_KEY = "moneytrail.session";

type StoredSession = AuthSession & { storedAt: number };

function isBrowser() {
  return typeof window !== "undefined";
}

export function saveSession(session: AuthSession): void {
  if (!isBrowser()) return;
  const stored: StoredSession = { ...session, storedAt: Date.now() };
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stored));
}

export function loadSession(): StoredSession | null {
  if (!isBrowser()) return null;

  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw) as Partial<StoredSession>;
    if (
      typeof parsed.accessToken !== "string" ||
      typeof parsed.storedAt !== "number" ||
      typeof parsed.expiresIn !== "number" ||
      !parsed.user
    ) {
      return null;
    }
    return parsed as StoredSession;
  } catch {
    return null;
  }
}

export function isSessionExpired(session: StoredSession): boolean {
  const expiresAt = session.storedAt + session.expiresIn * 1000;
  return Date.now() >= expiresAt;
}

export function clearSession(): void {
  if (!isBrowser()) return;
  window.localStorage.removeItem(STORAGE_KEY);
}
