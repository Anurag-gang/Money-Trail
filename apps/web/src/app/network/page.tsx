import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell";
import { NetworkWorkspace } from "@/components/network/network-workspace";

export const metadata: Metadata = {
  title: "Network Intelligence",
  description:
    "Explore accounts and transfers as an interactive money-movement graph.",
};

export default function NetworkPage() {
  return (
    <AppShell>
      <NetworkWorkspace />
    </AppShell>
  );
}
