import Link from "next/link";
import type { ReactNode } from "react";
import { Check } from "lucide-react";
import { Brand } from "@/components/brand";

const assurances = [
  "Validated, audited writes on every transaction",
  "Graph-native layering and circular-flow analysis",
  "Case evidence you can hand to a reviewer",
];

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-screen bg-canvas lg:grid-cols-[1fr_0.85fr]">
      <div className="flex flex-col px-5 py-8 sm:px-10 lg:px-14">
        <div className="flex items-center justify-between gap-4">
          <Brand />
          <Link
            href="/"
            className="text-sm font-medium text-ink-muted transition-colors hover:text-ink"
          >
            Back to site
          </Link>
        </div>

        <div className="flex flex-1 items-center justify-center py-12">
          <div className="w-full max-w-md">{children}</div>
        </div>

        <p className="text-center text-xs text-ink-muted">
          Synthetic data only in demo mode. Do not upload real customer data.
        </p>
      </div>

      <aside className="relative hidden overflow-hidden bg-ink px-12 py-14 text-ink-inverse lg:flex lg:flex-col lg:justify-between">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-20 top-10 size-80 rounded-full bg-accent/20 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 -left-16 size-80 rounded-full bg-teal/15 blur-3xl"
        />

        <div className="relative">
          <p className="text-eyebrow text-ink-inverse/50">Investigator workspace</p>
          <p className="mt-6 max-w-md text-2xl font-medium leading-snug tracking-tight">
            “The question is never whether money moved. It is who moved it, for
            whom, and what it was hiding.”
          </p>
          <p className="mt-4 font-mono text-xs uppercase tracking-[0.18em] text-ink-inverse/50">
            MONEY TRAIL field notes
          </p>
        </div>

        <ul className="relative space-y-3">
          {assurances.map((item) => (
            <li
              key={item}
              className="flex items-start gap-2.5 text-sm text-ink-inverse/70"
            >
              <Check
                aria-hidden="true"
                className="mt-0.5 size-4 shrink-0 text-teal"
              />
              {item}
            </li>
          ))}
        </ul>
      </aside>
    </div>
  );
}
