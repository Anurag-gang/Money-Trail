import Link from "next/link";
import type { Metadata } from "next";
import {
  ArrowRight,
  Check,
  FileText,
  Layers,
  Network,
  RefreshCcw,
  ShieldCheck,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Hero } from "@/components/landing/hero";
import { Reveal } from "@/components/landing/reveal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

export const metadata: Metadata = {
  title: "Financial crime intelligence",
};

const capabilities = [
  {
    icon: Network,
    title: "Entity resolution",
    copy: "Merge accounts, aliases and counterparties into a single subject. Every link keeps its provenance so an investigator can defend it later.",
    tone: "text-teal",
    wash: "bg-teal-soft",
  },
  {
    icon: Layers,
    title: "Layering detection",
    copy: "Surface pass-through accounts, rapid velocity and fan-in / fan-out structures directly from the transaction graph.",
    tone: "text-amber",
    wash: "bg-amber-soft",
  },
  {
    icon: RefreshCcw,
    title: "Circular flow tracing",
    copy: "Find funds that leave an origin and return through a chain of intermediaries — the signature of a closed laundering loop.",
    tone: "text-crimson",
    wash: "bg-crimson-soft",
  },
  {
    icon: FileText,
    title: "Case-ready evidence",
    copy: "Assemble timelines, annotations and exportable narratives so a finding becomes a reviewable case, not a screenshot.",
    tone: "text-violet",
    wash: "bg-violet-soft",
  },
];

const steps = [
  {
    number: "01",
    title: "Ingest",
    copy: "Load accounts, transactions and scenarios through a validated API. Every write is audited and idempotent.",
    points: ["Typed transaction model", "Self-transfer guards", "Immutable audit log"],
  },
  {
    number: "02",
    title: "Trace",
    copy: "Run graph queries over the live ledger to follow value across hops, counterparties and time windows.",
    points: ["Multi-hop traversal", "Risk scoring", "Scenario replay"],
  },
  {
    number: "03",
    title: "Report",
    copy: "Turn a path into evidence. Annotate nodes, freeze the result and hand it to review with full context.",
    points: ["Case timelines", "Analyst notes", "Exportable findings"],
  },
];

const signals = [
  {
    tone: "crimson" as const,
    label: "Circular flow",
    detail: "origin → 4 intermediaries → origin",
    score: "0.86",
    verdict: "high",
  },
  {
    tone: "amber" as const,
    label: "Structuring",
    detail: "11 transfers below reporting threshold",
    score: "0.74",
    verdict: "review",
  },
  {
    tone: "teal" as const,
    label: "Dormant burst",
    detail: "idle 214 days, 9 transfers in 48 hours",
    score: "0.68",
    verdict: "watch",
  },
];

export default function Home() {
  return (
    <AppShell>
      <Hero />

      <section
        id="platform"
        className="mx-auto w-full max-w-6xl scroll-mt-20 px-5 py-20 sm:px-8 lg:py-24"
      >
        <Reveal className="max-w-2xl">
          <p className="text-eyebrow text-accent">The platform</p>
          <h2 className="mt-3 text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
            One graph. Every question an investigator needs to ask.
          </h2>
          <p className="mt-4 text-base leading-relaxed text-ink-soft">
            Transaction monitoring usually stops at a red flag. MONEY TRAIL keeps
            going — resolving who is behind an account, how value moved, and what
            evidence supports the conclusion.
          </p>
        </Reveal>

        <div className="mt-12 grid gap-4 sm:grid-cols-2">
          {capabilities.map((capability, index) => (
            <Reveal key={capability.title} delay={index * 0.05}>
              <Card className="h-full transition-shadow duration-200 hover:shadow-lift">
                <CardContent className="flex h-full flex-col gap-4 p-6">
                  <span
                    className={`inline-flex size-10 items-center justify-center rounded-lg ${capability.wash} ${capability.tone}`}
                  >
                    <capability.icon aria-hidden="true" className="size-5" />
                  </span>
                  <div>
                    <h3 className="text-lg font-semibold text-ink">
                      {capability.title}
                    </h3>
                    <p className="mt-2 text-sm leading-relaxed text-ink-soft">
                      {capability.copy}
                    </p>
                  </div>
                </CardContent>
              </Card>
            </Reveal>
          ))}
        </div>
      </section>

      <section
        id="how-it-works"
        className="scroll-mt-20 border-y border-line bg-surface"
      >
        <div className="mx-auto w-full max-w-6xl px-5 py-20 sm:px-8 lg:py-24">
          <Reveal className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
            <div className="max-w-xl">
              <p className="text-eyebrow text-accent">How it works</p>
              <h2 className="mt-3 text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
                From raw feed to reviewable case.
              </h2>
            </div>
            <p className="max-w-sm text-sm leading-relaxed text-ink-muted">
              The pipeline is deliberately boring: validated ingest, deterministic
              graph analysis, human-readable output.
            </p>
          </Reveal>

          <ol className="mt-12 grid gap-px overflow-hidden rounded-xl border border-line bg-line md:grid-cols-3">
            {steps.map((step, index) => (
              <Reveal
                as="li"
                key={step.number}
                delay={index * 0.06}
                className="h-full bg-surface p-6 lg:p-8"
              >
                <span className="font-mono text-xs tracking-[0.2em] text-ink-muted">
                  {step.number}
                </span>
                <h3 className="mt-4 text-xl font-semibold text-ink">
                  {step.title}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-ink-soft">
                  {step.copy}
                </p>
                <ul className="mt-5 space-y-2">
                  {step.points.map((point) => (
                    <li
                      key={point}
                      className="flex items-start gap-2 text-sm text-ink-muted"
                    >
                      <Check
                        aria-hidden="true"
                        className="mt-0.5 size-4 shrink-0 text-teal"
                      />
                      {point}
                    </li>
                  ))}
                </ul>
              </Reveal>
            ))}
          </ol>
        </div>
      </section>

      <section
        id="intelligence"
        className="mx-auto w-full max-w-6xl scroll-mt-20 px-5 py-20 sm:px-8 lg:py-24"
      >
        <div className="grid gap-12 lg:grid-cols-[0.95fr_1.05fr] lg:items-center">
          <Reveal>
            <p className="text-eyebrow text-accent">Intelligence layer</p>
            <h2 className="mt-3 text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
              Signals that explain themselves.
            </h2>
            <p className="mt-4 text-base leading-relaxed text-ink-soft">
              A score is only useful if an analyst can see the path behind it.
              Every signal carries the accounts involved, the hops taken and the
              rule that fired.
            </p>

            <ul className="mt-8 space-y-4">
              {[
                {
                  title: "Explainable by default",
                  copy: "Each alert links back to the exact transaction path and rule version.",
                },
                {
                  title: "Built for review",
                  copy: "Analysts can annotate, dismiss or escalate without losing the original evidence.",
                },
                {
                  title: "Auditable end to end",
                  copy: "Writes, rule runs and case decisions are recorded in an append-only log.",
                },
              ].map((item) => (
                <li key={item.title} className="flex gap-3">
                  <span className="mt-1 inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-success-soft text-success">
                    <ShieldCheck aria-hidden="true" className="size-3.5" />
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-ink">{item.title}</p>
                    <p className="mt-0.5 text-sm leading-relaxed text-ink-muted">
                      {item.copy}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </Reveal>

          <Reveal delay={0.1}>
            <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-lift">
              <div className="flex items-center justify-between border-b border-line px-5 py-4">
                <div>
                  <p className="text-eyebrow text-ink-muted">Signal queue</p>
                  <p className="mt-1 text-sm font-semibold text-ink">
                    Synthetic scenario · demo dataset
                  </p>
                </div>
                <Badge tone="accent">3 open</Badge>
              </div>

              <ul className="divide-y divide-line">
                {signals.map((signal) => (
                  <li
                    key={signal.label}
                    className="flex items-center gap-4 px-5 py-4"
                  >
                    <span
                      aria-hidden="true"
                      className={`size-2.5 shrink-0 rounded-full ${
                        signal.tone === "crimson"
                          ? "bg-crimson"
                          : signal.tone === "amber"
                            ? "bg-amber"
                            : "bg-teal"
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <p className="truncate text-sm font-medium text-ink">
                          {signal.label}
                        </p>
                        <Badge tone={signal.tone}>{signal.verdict}</Badge>
                      </div>
                      <p className="mt-0.5 truncate font-mono text-xs text-ink-muted">
                        {signal.detail}
                      </p>
                    </div>
                    <span className="font-mono text-sm tabular-nums text-ink-soft">
                      {signal.score}
                    </span>
                  </li>
                ))}
              </ul>

              <div className="flex items-center justify-between border-t border-line bg-surface-muted px-5 py-3">
                <p className="font-mono text-[0.625rem] uppercase tracking-[0.16em] text-ink-muted">
                  Ruleset v1 · synthetic data
                </p>
                <span className="font-mono text-[0.625rem] uppercase tracking-[0.16em] text-teal">
                  deterministic
                </span>
              </div>
            </div>
          </Reveal>
        </div>
      </section>

      <section className="px-5 pb-20 sm:px-8 lg:pb-24">
        <Reveal className="mx-auto w-full max-w-6xl">
          <div className="relative overflow-hidden rounded-2xl bg-ink px-6 py-12 text-ink-inverse sm:px-10 lg:px-14 lg:py-16">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -right-24 -top-24 size-72 rounded-full bg-accent/25 blur-3xl"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -bottom-32 -left-16 size-72 rounded-full bg-teal/20 blur-3xl"
            />

            <div className="relative flex flex-col gap-8 lg:flex-row lg:items-end lg:justify-between">
              <div className="max-w-xl">
                <p className="text-eyebrow text-ink-inverse/60">Demo workspace</p>
                <h2 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">
                  Open the trail. Start with a scenario.
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-ink-inverse/70 sm:text-base">
                  The demo seeds a synthetic layering and circular-flow case so you
                  can walk the graph end to end before connecting real data.
                </p>
              </div>

              <div className="flex flex-col gap-3 sm:flex-row">
                <Button asChild size="lg" className="bg-canvas text-ink hover:bg-white">
                  <Link href="/register">
                    Create an account
                    <ArrowRight aria-hidden="true" />
                  </Link>
                </Button>
                <Button
                  asChild
                  size="lg"
                  variant="outline"
                  className="border-white/25 text-ink-inverse hover:border-white/50 hover:bg-white/10"
                >
                  <Link href="/login">Sign in</Link>
                </Button>
              </div>
            </div>
          </div>
        </Reveal>
      </section>
    </AppShell>
  );
}
