import Link from "next/link";
import { cn } from "@/lib/utils";

export function BrandMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className={cn("size-8", className)}
    >
      <rect width="32" height="32" rx="9" fill="var(--ink)" />
      <path
        d="M8.5 21.5c2.6 0 4-2.4 5.2-5.1 1.1-2.5 2.4-4.9 4.8-4.9 2 0 3.2 1.6 4.9 1.6"
        stroke="var(--canvas)"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
      <circle cx="8.5" cy="21.5" r="2.2" fill="var(--amber)" />
      <circle cx="18.5" cy="11.5" r="2.2" fill="var(--teal)" />
      <circle cx="23.5" cy="13.1" r="2.2" fill="var(--crimson)" />
    </svg>
  );
}

export function Brand({
  className,
  href = "/",
}: {
  className?: string;
  href?: string;
}) {
  return (
    <Link
      href={href}
      className={cn(
        "group inline-flex items-center gap-2.5 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40",
        className,
      )}
      aria-label="MONEY TRAIL home"
    >
      <BrandMark className="transition-transform duration-300 group-hover:-rotate-6" />
      <span className="flex flex-col leading-none">
        <span className="font-mono text-[0.95rem] font-semibold tracking-[0.18em] text-ink">
          MONEY TRAIL
        </span>
        <span className="mt-1 font-mono text-[0.5625rem] uppercase tracking-[0.22em] text-ink-muted">
          Financial crime intelligence
        </span>
      </span>
    </Link>
  );
}
