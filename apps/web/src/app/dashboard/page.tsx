import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell";
import { DashboardGate } from "@/components/dashboard/dashboard-gate";

export const metadata: Metadata = {
  title: "Workspace",
  description: "Your MONEY TRAIL investigator workspace.",
};

export default function DashboardPage() {
  return (
    <AppShell>
      <DashboardGate />
    </AppShell>
  );
}
