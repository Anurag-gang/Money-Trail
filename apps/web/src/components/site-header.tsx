import Link from "next/link";
import { cacheLife } from "next/cache";
import { ArrowUpRight, Menu } from "lucide-react";
import { Brand } from "@/components/brand";
import { Button } from "@/components/ui/button";

const navigation = [
  { href: "/#platform", label: "Platform" },
  { href: "/#how-it-works", label: "How it works" },
  { href: "/#intelligence", label: "Intelligence" },
];

/**
 * Reading the clock during prerender is unstable, so the year is cached once
 * instead of forcing every page that shares the footer to render dynamically.
 */
async function CopyrightYear() {
  "use cache";
  cacheLife("max");
  return <>{new Date().getFullYear()}</>;
}


export function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-line/80 bg-canvas/85 backdrop-blur-md">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-4 px-5 sm:px-8">
        <Brand />

        <nav aria-label="Primary" className="hidden items-center gap-1 md:flex">
          {navigation.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="rounded-md px-3 py-2 text-sm font-medium text-ink-soft transition-colors hover:bg-canvas-deep hover:text-ink"
            >
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="hidden items-center gap-2 md:flex">
          <Button asChild variant="ghost" size="sm">
            <Link href="/login">Sign in</Link>
          </Button>
          <Button asChild size="sm">
            <Link href="/register">
              Open workspace
              <ArrowUpRight aria-hidden="true" />
            </Link>
          </Button>
        </div>

        <details className="group relative md:hidden">
          <summary className="flex size-10 cursor-pointer list-none items-center justify-center rounded-lg border border-line bg-surface text-ink-soft transition-colors hover:text-ink [&::-webkit-details-marker]:hidden">
            <Menu aria-hidden="true" className="size-5" />
            <span className="sr-only">Toggle navigation</span>
          </summary>
          <div className="absolute right-0 top-12 w-60 rounded-xl border border-line bg-surface p-2 shadow-lift">
            <nav aria-label="Mobile" className="flex flex-col">
              {navigation.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className="rounded-md px-3 py-2.5 text-sm font-medium text-ink-soft hover:bg-surface-muted hover:text-ink"
                >
                  {item.label}
                </Link>
              ))}
            </nav>
            <div className="mt-2 flex flex-col gap-2 border-t border-line pt-2">
              <Button asChild variant="secondary" size="sm">
                <Link href="/login">Sign in</Link>
              </Button>
              <Button asChild size="sm">
                <Link href="/register">Open workspace</Link>
              </Button>
            </div>
          </div>
        </details>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="border-t border-line bg-canvas">
      <div className="mx-auto grid w-full max-w-6xl gap-10 px-5 py-12 sm:px-8 md:grid-cols-[1.4fr_1fr_1fr]">
        <div className="space-y-4">
          <Brand />
          <p className="max-w-xs text-sm leading-relaxed text-ink-muted">
            A working environment for investigators who need to see how money
            moves — not just where it landed.
          </p>
        </div>

        <nav aria-label="Product" className="space-y-3 text-sm">
          <p className="text-eyebrow text-ink-muted">Product</p>
          <ul className="space-y-2">
            <li>
              <Link className="text-ink-soft hover:text-ink" href="/#platform">
                Platform
              </Link>
            </li>
            <li>
              <Link className="text-ink-soft hover:text-ink" href="/#how-it-works">
                How it works
              </Link>
            </li>
            <li>
              <Link className="text-ink-soft hover:text-ink" href="/#intelligence">
                Intelligence layer
              </Link>
            </li>
          </ul>
        </nav>

        <nav aria-label="Account" className="space-y-3 text-sm">
          <p className="text-eyebrow text-ink-muted">Account</p>
          <ul className="space-y-2">
            <li>
              <Link className="text-ink-soft hover:text-ink" href="/login">
                Sign in
              </Link>
            </li>
            <li>
              <Link className="text-ink-soft hover:text-ink" href="/register">
                Create an account
              </Link>
            </li>
            <li>
              <Link className="text-ink-soft hover:text-ink" href="/dashboard">
                Workspace
              </Link>
            </li>
          </ul>
        </nav>
      </div>

      <div className="border-t border-line">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-2 px-5 py-5 text-xs text-ink-muted sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <p>© <CopyrightYear /> MONEY TRAIL. Synthetic data only in demo mode.</p>
          <p className="font-mono uppercase tracking-[0.16em]">
            Evidence over intuition
          </p>
        </div>
      </div>
    </footer>
  );
}
