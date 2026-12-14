import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { listComplaints, resolveComplaint } from "@/lib/ops.functions";
import { AppShell } from "@/components/ops/AppShell";
import { Page, PageHeader, EmptyState, ErrorState, TableSkeleton } from "@/components/ops/Page";
import { COMPLAINT_LABELS } from "@/components/ops/ParcelExtras";
import { formatDateTime } from "@/lib/format";
import { useMe } from "@/lib/use-me";
import { MessageSquareWarning } from "lucide-react";

export const Route = createFileRoute("/complaints")({
  head: () => ({ meta: [{ title: "Complaints — Parcelo" }] }),
  component: ComplaintsPage,
});

function ComplaintsPage() {
  const { data: me } = useMe();
  const qc = useQueryClient();
  const [status, setStatus] = useState<"open" | "resolved">("open");
  const q = useQuery({ queryKey: ["complaints", { status }], queryFn: () => listComplaints({ data: { status } }) });
  const resolve = useMutation({
    mutationFn: (v: { id: string; resolution: string }) => resolveComplaint({ data: v }),
    onSuccess: () => { toast.success("Complaint resolved"); qc.invalidateQueries({ queryKey: ["complaints"] }); },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <AppShell>
      <Page>
        <PageHeader eyebrow="Service" title="Complaints" description="Customer and courier issues raised against parcels. Raise new ones from a parcel's page." />
        <div className="mb-3 flex gap-1.5">
          {(["open", "resolved"] as const).map((s) => (
            <button key={s} onClick={() => setStatus(s)} className={`rounded-md border px-3 py-1 text-xs capitalize ${status === s ? "bg-primary text-primary-foreground" : "bg-surface hover:bg-accent"}`}>{s}</button>
          ))}
        </div>
        {q.isLoading && <TableSkeleton rows={5} cols={4} />}
        {q.isError && <ErrorState message={(q.error as Error).message} />}
        {q.data?.length === 0 && <EmptyState icon={MessageSquareWarning} title={`No ${status} complaints`} description="Nothing to show here." />}
        <ul className="space-y-2">
          {q.data?.map((c) => (
            <li key={c.id} className="rounded-lg border bg-surface p-4 text-sm shadow-panel">
              <div className="flex flex-wrap items-center gap-2">
                <b>{COMPLAINT_LABELS[c.category] ?? c.category}</b>
                {c.parcels && (
                  <Link to="/parcels/$id" params={{ id: c.parcels.id }} className="font-mono text-primary hover:underline">{c.parcels.parcel_no}</Link>
                )}
                <span className="text-muted-foreground">{c.parcels?.orders?.customer_name}</span>
                <span className="ml-auto text-xs text-muted-foreground">{formatDateTime(c.created_at)} · {c.created_by_name ?? ""}</span>
              </div>
              <p className="mt-1">{c.description}</p>
              {c.status === "resolved" ? (
                <p className="mt-1 text-xs text-muted-foreground">Resolved by {c.resolved_by_name}: {c.resolution}</p>
              ) : (
                me?.canWrite && (
                  <button
                    onClick={() => { const r = prompt("Resolution note"); if (r && r.trim().length >= 3) resolve.mutate({ id: c.id, resolution: r.trim() }); }}
                    className="mt-2 rounded-md border px-2.5 py-1 text-xs hover:bg-accent"
                  >Resolve</button>
                )
              )}
            </li>
          ))}
        </ul>
      </Page>
    </AppShell>
  );
}
