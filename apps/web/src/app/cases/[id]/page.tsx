import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { CaseDetailWorkspace } from "@/components/cases/case-detail-workspace";

async function CaseDetailLoader({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <CaseDetailWorkspace caseId={id} />;
}

export default function CaseDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <AppShell>
      <Suspense
        fallback={
          <div className="mx-auto max-w-6xl px-5 py-16 text-sm text-ink-muted sm:px-8">
            Loading case dossier...
          </div>
        }
      >
        <CaseDetailLoader params={params} />
      </Suspense>
    </AppShell>
  );
}
