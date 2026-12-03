import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium",
  {
    variants: {
      tone: {
        neutral: "border-line-strong bg-surface-muted text-ink-soft",
        accent: "border-accent/25 bg-accent-soft text-accent-ink",
        teal: "border-teal/25 bg-teal-soft text-teal",
        amber: "border-amber/25 bg-amber-soft text-amber",
        crimson: "border-crimson/25 bg-crimson-soft text-crimson",
        violet: "border-violet/25 bg-violet-soft text-violet",
        success: "border-success/25 bg-success-soft text-success",
      },
    },
    defaultVariants: {
      tone: "neutral",
    },
  },
);

function Badge({
  className,
  tone,
  ...props
}: React.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ tone }), className)} {...props} />;
}

export { Badge, badgeVariants };
