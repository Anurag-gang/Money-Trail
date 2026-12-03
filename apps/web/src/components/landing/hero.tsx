"use client";

import { useEffect, useRef } from "react";
import gsap from "gsap";
import { ArrowRight, Fingerprint } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { NetworkVisual } from "@/components/landing/network-visual";

const signals = [
  { label: "Entity resolution", value: "Accounts · People · Companies" },
  { label: "Flow analysis", value: "Layering · Circularity · Velocity" },
  { label: "Evidence", value: "Cases · Narratives · Audit trail" },
];

export function Hero() {
  const scope = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = scope.current;
    if (!root) return;

    const media = gsap.matchMedia();

    media.add("(prefers-reduced-motion: no-preference)", () => {
      const timeline = gsap.timeline({ defaults: { ease: "power3.out" } });

      timeline
        .from("[data-hero='eyebrow']", { y: 10, opacity: 0, duration: 0.5 })
        .from(
          "[data-hero='title'] > span",
          { y: 24, opacity: 0, duration: 0.7, stagger: 0.08 },
          "-=0.2",
        )
        .from(
          "[data-hero='copy']",
          { y: 14, opacity: 0, duration: 0.6 },
          "-=0.35",
        )
        .from(
          "[data-hero='actions'] > *",
          { y: 12, opacity: 0, duration: 0.5, stagger: 0.08 },
          "-=0.3",
        )
        .from(
          "[data-hero='signals'] > *",
          { y: 12, opacity: 0, duration: 0.5, stagger: 0.07 },
          "-=0.25",
        )
        .from(
          "[data-hero='visual']",
          { y: 18, opacity: 0, scale: 0.985, duration: 0.8 },
          "-=0.55",
        );
    });

    return () => media.revert();
  }, []);

  return (
    <section ref={scope} className="relative overflow-hidden border-b border-line">
      <div className="pointer-events-none absolute inset-0 bg-grid opacity-70" aria-hidden="true" />
      <div className="pointer-events-none absolute inset-0 bg-radial-fade" aria-hidden="true" />

      <div className="relative mx-auto grid w-full max-w-6xl gap-14 px-5 pb-16 pt-14 sm:px-8 lg:grid-cols-[1.02fr_0.98fr] lg:items-center lg:gap-12 lg:pb-24 lg:pt-20">
        <div>
          <div data-hero="eyebrow">
            <Badge tone="teal" className="gap-2">
              <Fingerprint aria-hidden="true" className="size-3.5" />
              Synthetic demo · live transaction graph
            </Badge>
          </div>

          <h1
            data-hero="title"
            className="mt-6 text-4xl font-semibold leading-[1.05] tracking-[-0.03em] text-ink sm:text-5xl lg:text-6xl"
          >
            <span className="block">Follow the money.</span>
            <span className="block">
              Find the{" "}
              <span className="relative inline-block">
                <span className="relative z-10">crime.</span>
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-1 z-0 h-3 -rotate-1 bg-amber/45"
                />
              </span>
            </span>
          </h1>

          <p
            data-hero="copy"
            className="mt-6 max-w-xl text-base leading-relaxed text-ink-soft sm:text-lg"
          >
            MONEY TRAIL turns raw transaction feeds into an investigation
            surface — resolving entities, surfacing layering chains and
            assembling case-ready evidence from a single connected graph.
          </p>

          <div data-hero="actions" className="mt-8 flex flex-col gap-3 sm:flex-row">
            <Button asChild size="lg">
              <Link href="/register">
                Open the workspace
                <ArrowRight aria-hidden="true" />
              </Link>
            </Button>
            <Button asChild size="lg" variant="secondary">
              <Link href="/login">Sign in to a case</Link>
            </Button>
          </div>

          <dl
            data-hero="signals"
            className="mt-12 grid gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-3"
          >
            {signals.map((signal) => (
              <div key={signal.label} className="bg-surface px-4 py-4">
                <dt className="text-eyebrow text-ink-muted">{signal.label}</dt>
                <dd className="mt-2 text-sm font-medium leading-snug text-ink">
                  {signal.value}
                </dd>
              </div>
            ))}
          </dl>
        </div>

        <div data-hero="visual">
          <figure className="overflow-hidden rounded-2xl border border-line bg-surface shadow-lift">
            <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
              <div className="flex items-center gap-2">
                <span className="size-2 rounded-full bg-crimson" aria-hidden="true" />
                <span className="size-2 rounded-full bg-amber" aria-hidden="true" />
                <span className="size-2 rounded-full bg-teal" aria-hidden="true" />
                <span className="ml-2 font-mono text-[0.6875rem] uppercase tracking-[0.16em] text-ink-muted">
                  Flow trace / 4 hops
                </span>
              </div>
              <span className="font-mono text-[0.625rem] uppercase tracking-[0.16em] text-teal">
                live
              </span>
            </div>

            <NetworkVisual className="h-[300px] w-full sm:h-[340px]" />

            <figcaption className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line px-4 py-3 font-mono text-[0.625rem] uppercase tracking-[0.14em] text-ink-muted">
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2 rounded-full bg-teal" aria-hidden="true" />
                origin
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2 rounded-full bg-amber" aria-hidden="true" />
                intermediary
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2 rounded-full bg-crimson" aria-hidden="true" />
                destination
              </span>
              <span className="ml-auto text-ink-muted/80">synthetic</span>
            </figcaption>
          </figure>
        </div>
      </div>
    </section>
  );
}
