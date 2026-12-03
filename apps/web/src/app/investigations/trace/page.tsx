import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell";
import { TraceWorkspace } from "@/components/investigations/trace-workspace";

export const metadata: Metadata = {
  title: "Follow the Money",
  description:
    "Trace multi-hop fund flows, cycles, intermediaries and repeated transfers.",
};

export default function TracePage() {
  return (
    <AppShell>
      <TraceWorkspace />
    </AppShell>
  );
}
