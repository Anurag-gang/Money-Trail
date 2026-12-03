import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const alertVariants = cva(
  "relative w-full rounded-lg border px-4 py-3 text-sm [&>svg]:absolute [&>svg]:left-4 [&>svg]:top-3.5 [&>svg]:size-4 [&>svg~*]:pl-6",
  {
    variants: {
      tone: {
        info: "border-accent/25 bg-accent-soft text-accent-ink [&>svg]:text-accent",
        success: "border-success/25 bg-success-soft text-success [&>svg]:text-success",
        warning: "border-amber/30 bg-amber-soft text-amber [&>svg]:text-amber",
        error: "border-crimson/25 bg-crimson-soft text-crimson [&>svg]:text-crimson",
      },
    },
    defaultVariants: {
      tone: "info",
    },
  },
);

function Alert({
  className,
  tone,
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof alertVariants>) {
  return (
    <div role="alert" className={cn(alertVariants({ tone }), className)} {...props} />
  );
}

function AlertTitle({ className, ...props }: React.ComponentProps<"p">) {
  return <p className={cn("font-medium leading-snug", className)} {...props} />;
}

function AlertDescription({ className, ...props }: React.ComponentProps<"p">) {
  return <p className={cn("mt-0.5 leading-relaxed opacity-90", className)} {...props} />;
}

export { Alert, AlertTitle, AlertDescription };
