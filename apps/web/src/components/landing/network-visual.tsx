"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { NetworkFallback } from "@/components/landing/network-fallback";

const NetworkScene = dynamic(
  () => import("@/components/landing/network-scene").then((mod) => mod.NetworkScene),
  { ssr: false },
);

const subscribeToNothing = () => () => {};

function subscribeToReducedMotion(onChange: () => void) {
  const query = window.matchMedia("(prefers-reduced-motion: reduce)");
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

/**
 * Loads the WebGL graph only when it can actually be seen, and never for
 * visitors who ask for reduced motion. The SVG fallback is always the first
 * paint so the layout never shifts.
 */
export function NetworkVisual({ className }: { className?: string }) {
  const container = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(false);

  const mounted = useSyncExternalStore(
    subscribeToNothing,
    () => true,
    () => false,
  );
  const reducedMotion = useSyncExternalStore(
    subscribeToReducedMotion,
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    () => false,
  );

  useEffect(() => {
    if (!mounted || reducedMotion) return;
    const element = container.current;
    if (!element || !("IntersectionObserver" in window)) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setInView(true);
          observer.disconnect();
        }
      },
      { rootMargin: "140px" },
    );

    observer.observe(element);
    return () => observer.disconnect();
  }, [mounted, reducedMotion]);

  const supportsObserver =
    typeof window !== "undefined" && "IntersectionObserver" in window;
  const showScene =
    mounted && !reducedMotion && (inView || !supportsObserver);

  return (
    <div ref={container} className={className}>
      {showScene ? (
        <NetworkScene />
      ) : (
        <NetworkFallback className="h-full w-full" />
      )}
    </div>
  );
}
