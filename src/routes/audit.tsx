import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { listAudit } from "@/lib/ops.functions";
import { AppShell } from "@/components/ops/AppShell";
import { Page, PageHeader, ErrorState, TableSkeleton } from "@/components/ops/Page";
import { formatDateTime } from "@/lib/format";
import { useMe } from "@/lib/use-me";

export const Route = createFileRoute("/audit")({
  head: () => ({ meta: [{ title: "Audit log — Parcelo" }] }),
  component: AuditPage,
});

function AuditPage() {
  const { data: me } = useMe();
  const isAdmin = !!me?.roles.includes("super_admin");
  const q = useQuery({ queryKey: ["audit"], queryFn: () => listAudit(), enabled: isAdmin });
  return (
    <AppShell>
      <Page>
        <PageHeader eyebrow="Administration" title="Audit log" description="Latest 200 changes to couriers, dispatches, settlements, payments, complaints and roles." />
        {me && !isAdmin && <p className="text-sm text-muted-foreground">Only a super admin can view the audit log.</p>}
        {q.isLoading && <TableSkeleton rows={6} cols={4} />}
        {q.isError && <ErrorState message={(q.error as Error).message} />}
        {q.data && (
          <div className="data-panel overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b bg-muted/40 text-muted-foreground">
                <tr><th className="px-3 py-2.5">When</th><th className="px-3">Who</th><th className="px-3">Action</th><th className="px-3">Entity</th><th className="px-3">Change</th></tr>
              </thead>
              <tbody className="divide-y">
                {q.data.map((r) => (
                  <tr key={r.id} className="align-top">
                    <td className="whitespace-nowrap px-3 py-2">{formatDateTime(r.at)}</td>
                    <td className="px-3">{r.actor_name ?? "system"}</td>
                    <td className="px-3 font-mono">{r.action}</td>
                    <td className="px-3 font-mono">{r.entity}</td>
                    <td className="max-w-md px-3"><code className="line-clamp-2 break-all text-[11px] text-muted-foreground">{JSON.stringify(r.after ?? r.before)}</code></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Page>
    </AppShell>
  );
}
