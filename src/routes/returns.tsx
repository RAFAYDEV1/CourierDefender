import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueries, useMutation, useQueryClient } from "@tanstack/react-query";
import { Undo2, Search, PackageCheck, PackageX } from "lucide-react";
import { toast } from "sonner";
import { listParcels, listCouriers, changeParcelStatus, type ParcelFilters } from "@/lib/ops.functions";
import { AppShell } from "@/components/ops/AppShell";
import { Page, PageHeader, EmptyState, ErrorState, TableSkeleton, Pager } from "@/components/ops/Page";
import { StatusBadge } from "@/components/ops/StatusBadge";
import { formatPkr, formatDate, formatNumber } from "@/lib/format";
import { useDebounced, useMe } from "@/lib/use-me";
import { PARCEL_STATUS_META, type ParcelStatus } from "@/lib/status";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/returns")({
  head: () => ({
    meta: [
      { title: "Returns & reconciliation — Parcelo" },
      { name: "description", content: "Track returning parcels, confirm receipt and flag missing returns." },
      { property: "og:title", content: "Returns & reconciliation — Parcelo" },
      { property: "og:description", content: "Track returning parcels, confirm receipt and flag missing returns." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ReturnsPage,
});

const STAGES: { key: ParcelStatus; hint: string }[] = [
  { key: "returned", hint: "Marked returned by courier" },
  { key: "return_in_transit", hint: "On the way back" },
  { key: "return_received", hint: "Checked in at warehouse" },
  { key: "return_missing", hint: "Not received — claim needed" },
];
const OPEN: ParcelStatus[] = ["returned", "return_in_transit"];

function ReturnsPage() {
  const qc = useQueryClient();
  const { data: me } = useMe();
  const [stage, setStage] = useState<ParcelStatus | "open">("open");
  const [search, setSearch] = useState("");
  const q = useDebounced(search, 300);
  const [courier, setCourier] = useState("");
  const [page, setPage] = useState(1);
  const pageSize = 25;

  const { data: couriers } = useQuery({ queryKey: ["couriers"], queryFn: () => listCouriers(), staleTime: 60_000 });

  const counts = useQueries({
    queries: STAGES.map((s) => ({
      queryKey: ["returns-count", s.key, courier],
      queryFn: () => listParcels({ data: { status: [s.key], courier: courier || undefined, page: 1, pageSize: 5 } }),
    })),
  });

  const filters: ParcelFilters = {
    q: q.trim() || undefined,
    status: stage === "open" ? OPEN : [stage],
    courier: courier || undefined,
    page,
    pageSize,
  };
  const list = useQuery({
    queryKey: ["returns", filters],
    queryFn: () => listParcels({ data: filters }),
    placeholderData: (p) => p,
  });

  const mutate = useMutation({
    mutationFn: (v: { id: string; to: ParcelStatus; note: string }) => changeParcelStatus({ data: v }),
    onSuccess: (_d, v) => {
      toast.success(`Marked ${PARCEL_STATUS_META[v.to].label.toLowerCase()}`);
      qc.invalidateQueries({ queryKey: ["returns"] });
      qc.invalidateQueries({ queryKey: ["returns-count"] });
      qc.invalidateQueries({ queryKey: ["parcels"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const missing = counts[3]?.data?.total ?? 0;

  return (
    <AppShell>
      <Page>
        <PageHeader
          eyebrow="Reverse logistics"
          title="Returns & reconciliation"
          description="Every parcel coming back is checked in or flagged — nothing gets lost between courier and warehouse."
        />

        <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {STAGES.map((s, i) => {
            const c = counts[i];
            const active = stage === s.key;
            return (
              <button
                key={s.key}
                onClick={() => { setStage(active ? "open" : s.key); setPage(1); }}
                className={cn(
                  "data-panel text-left p-4 transition-colors hover:bg-muted/40",
                  active && "ring-2 ring-primary",
                )}
                aria-pressed={active}
              >
                <div className="flex items-center justify-between">
                  <StatusBadge status={s.key} />
                </div>
                <div className="num mt-3 text-2xl font-semibold">
                  {c?.isLoading ? "—" : formatNumber(c?.data?.total ?? 0)}
                </div>
                <div className="mt-0.5 text-xs text-muted-foreground">{s.hint}</div>
              </button>
            );
          })}
        </div>

        {missing > 0 && (
          <div role="status" className="mb-4 rounded-md border border-danger/30 bg-danger/5 px-4 py-2.5 text-sm">
            <span className="font-semibold text-danger">{formatNumber(missing)} missing returns</span>{" "}
            — raise these with the courier before the next payment cycle.
          </div>
        )}

        <div className="mb-3 flex flex-wrap items-center gap-2">
          <div className="flex gap-1">
            <button
              onClick={() => { setStage("open"); setPage(1); }}
              className={cn("rounded-md px-3 py-1.5 text-xs font-medium border", stage === "open" ? "bg-primary text-primary-foreground border-primary" : "hover:bg-muted")}
            >
              Awaiting check-in
            </button>
          </div>
          <div className="relative flex-1 min-w-[220px]">
            <Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <input
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              placeholder="Search parcel, order, tracking or customer"
              aria-label="Search returns"
              className="w-full rounded-md border bg-background py-1.5 pl-8 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
          <select
            value={courier}
            onChange={(e) => { setCourier(e.target.value); setPage(1); }}
            aria-label="Filter by courier"
            className="rounded-md border bg-background px-2.5 py-1.5 text-sm"
          >
            <option value="">All couriers</option>
            {(couriers ?? []).map((c: { id: string; name: string }) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </div>

        <div className="data-panel overflow-hidden">
          {list.isLoading ? (
            <TableSkeleton cols={7} />
          ) : list.isError ? (
            <ErrorState message={(list.error as Error).message} onRetry={() => list.refetch()} />
          ) : !list.data?.rows.length ? (
            <EmptyState icon={Undo2} title="No returns here" description="Nothing matches this stage and filter." />
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="border-b bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2.5 text-left">Parcel</th>
                      <th className="px-3 py-2.5 text-left">Customer</th>
                      <th className="px-3 py-2.5 text-left">Courier</th>
                      <th className="px-3 py-2.5 text-left">Status</th>
                      <th className="px-3 py-2.5 text-left">Returned</th>
                      <th className="px-3 py-2.5 text-right">COD</th>
                      <th className="px-3 py-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {list.data.rows.map((r) => {
                      const open = OPEN.includes(r.status);
                      const busy = mutate.isPending && mutate.variables?.id === r.id;
                      return (
                        <tr key={r.id} className="hover:bg-muted/30">
                          <td className="px-3 py-2.5">
                            <Link to="/parcels/$id" params={{ id: r.id }} className="font-mono text-xs font-medium hover:underline">
                              {r.parcel_no}
                            </Link>
                            <div className="font-mono text-[11px] text-muted-foreground">{r.tracking_number ?? "—"}</div>
                          </td>
                          <td className="px-3 py-2.5">
                            <div>{r.customer_name}</div>
                            <div className="text-xs text-muted-foreground">{r.city ?? ""}</div>
                          </td>
                          <td className="px-3 py-2.5">{r.courier_name ?? "—"}</td>
                          <td className="px-3 py-2.5"><StatusBadge status={r.status} /></td>
                          <td className="px-3 py-2.5 num text-xs">
                            {r.returned_at ? formatDate(r.returned_at) : "—"}
                            {r.return_received_at && (
                              <div className="text-muted-foreground">in {formatDate(r.return_received_at)}</div>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-right num">{formatPkr(r.cod_amount)}</td>
                          <td className="px-3 py-2.5 text-right">
                            {open && me?.canWrite ? (
                              <div className="inline-flex gap-1.5">
                                <button
                                  disabled={busy}
<<<<<<< HEAD
                                  onClick={() => mutate.mutate({ id: r.id, to: "return_received", note: "Checked in at warehouse" })}
                                  className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium hover:bg-muted disabled:opacity-50"
                                >
                                  <PackageCheck className="size-3.5" aria-hidden /> Received
=======
                                  onClick={() =>
                                    r.status === "returned"
                                      ? mutate.mutate({ id: r.id, to: "return_in_transit", note: "Courier sending return back" })
                                      : mutate.mutate({ id: r.id, to: "return_received", note: "Checked in at warehouse" })
                                  }
                                  className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium hover:bg-muted disabled:opacity-50"
                                >
                                  <PackageCheck className="size-3.5" aria-hidden /> {r.status === "returned" ? "On its way" : "Received"}
>>>>>>> 0ec28a9e3851e18d28d65aa234a7b56f1046beaf
                                </button>
                                <button
                                  disabled={busy}
                                  onClick={() => {
                                    if (confirm(`Flag ${r.parcel_no} as missing? The courier will be liable.`))
                                      mutate.mutate({ id: r.id, to: "return_missing", note: "Return not received" });
                                  }}
                                  className="inline-flex items-center gap-1 rounded-md border border-danger/30 px-2 py-1 text-xs font-medium text-danger hover:bg-danger/5 disabled:opacity-50"
                                >
                                  <PackageX className="size-3.5" aria-hidden /> Missing
                                </button>
                              </div>
                            ) : (
                              <span className="text-xs text-muted-foreground">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <Pager page={page} pageSize={pageSize} total={list.data.total} onPage={setPage} />
            </>
          )}
        </div>
      </Page>
    </AppShell>
  );
}
