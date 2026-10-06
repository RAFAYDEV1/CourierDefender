import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Truck, Plus, ExternalLink, Calendar, Package } from "lucide-react";
import { listDispatches, listCouriers } from "@/lib/ops.functions";
import { AppShell } from "@/components/ops/AppShell";
import {
  Page,
  PageHeader,
  EmptyState,
  ErrorState,
  TableSkeleton,
  Pager,
} from "@/components/ops/Page";
import { formatPkr, formatDate, formatNumber } from "@/lib/format";
import { useMe } from "@/lib/use-me";

export const Route = createFileRoute("/dispatches/")({
  head: () => ({
    meta: [
      { title: "Dispatches — Parcelo" },
      { name: "description", content: "All courier dispatch batches." },
      { property: "og:title", content: "Dispatches — Parcelo" },
      { property: "og:description", content: "All courier dispatch batches." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: DispatchesListPage,
});

function DispatchesListPage() {
  const navigate = useNavigate();
  const { data: me } = useMe();
  const [selectedCourier, setSelectedCourier] = useState<string>("");
  const [page, setPage] = useState(1);
  const pageSize = 25;

  const { data: couriers } = useQuery({
    queryKey: ["couriers"],
    queryFn: () => listCouriers(),
  });

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["dispatches", { courier: selectedCourier, page, pageSize }],
    queryFn: () =>
      listDispatches({
        data: {
          courier: selectedCourier || undefined,
          page,
          pageSize,
        },
      }),
  });

  return (
    <AppShell>
      <Page>
        <PageHeader
          eyebrow="Manifests & Handoffs"
          title="Dispatch Batches"
          description="Group and track shipments handed over to carriers with atomic batch records"
          actions={
            me?.canWrite && (
              <Link
                to="/dispatches/new"
                className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90 transition-colors shadow-xs"
              >
                <Plus className="size-3.5" />
                <span>Create Dispatch Batch</span>
              </Link>
            )
          }
        />

        {/* Toolbar */}
        <div className="mb-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <select
              value={selectedCourier}
              onChange={(e) => {
                setSelectedCourier(e.target.value);
                setPage(1);
              }}
              className="h-9 rounded-md border bg-surface px-3 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="">All Carriers</option>
              {couriers?.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.code})
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Table Surface */}
        <div className="data-panel">
          {isLoading && <TableSkeleton rows={8} cols={7} />}

          {isError && (
            <ErrorState
              message={error instanceof Error ? error.message : "Failed to load dispatches."}
              onRetry={() => refetch()}
            />
          )}

          {data && data.rows.length === 0 && (
            <EmptyState
              icon={Truck}
              title="No dispatch batches found"
              description="No batches match the selected criteria. Create a new dispatch batch to hand over ready parcels."
              action={
                me?.canWrite ? (
                  <Link
                    to="/dispatches/new"
                    className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90"
                  >
                    <Plus className="size-3.5" />
                    <span>Create New Batch</span>
                  </Link>
                ) : undefined
              }
            />
          )}

          {data && data.rows.length > 0 && (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b bg-muted/40 font-semibold text-muted-foreground">
                    <tr>
                      <th className="py-2.5 pl-4 pr-3">Batch #</th>
                      <th className="px-3 py-2.5">Carrier</th>
                      <th className="px-3 py-2.5">Dispatch Date</th>
                      <th className="px-3 py-2.5 text-right">Parcels</th>
                      <th className="px-3 py-2.5 text-right">COD Total</th>
                      <th className="px-3 py-2.5 text-right">Total Weight</th>
                      <th className="px-3 py-2.5 text-right">Courier Fees</th>
                      <th className="px-3 py-2.5">Progress</th>
                      <th className="px-3 py-2.5">Status</th>
                      <th className="py-2.5 pl-3 pr-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {data.rows.map((b) => {
                      const total = b.parcel_count || 1;
                      const deliveredPct = Math.round(((b.delivered || 0) / total) * 100);

                      return (
                        <tr
                          key={b.id}
                          onClick={() =>
                            (navigate as any)({ to: "/dispatches/$id", params: { id: b.id } })
                          }
                          className="cursor-pointer hover:bg-accent/40 transition-colors"
                        >
                          <td className="py-3 pl-4 pr-3 font-medium">
                            <span className="num font-mono text-[12px] font-bold text-foreground">
                              {b.batch_no}
                            </span>
                            {b.notes && (
                              <div className="text-[10px] text-muted-foreground truncate max-w-[150px]">
                                {b.notes}
                              </div>
                            )}
                          </td>

                          <td className="px-3 py-3">
                            <div className="flex items-center gap-1.5">
                              <span className="rounded bg-muted px-1.5 py-0.2 font-mono text-[10px] font-bold border">
                                {b.courier_code}
                              </span>
                              <span className="font-semibold text-foreground">
                                {b.courier_name}
                              </span>
                            </div>
                          </td>

                          <td className="px-3 py-3 text-muted-foreground">
                            {formatDate(b.dispatch_date)}
                          </td>

                          <td className="num px-3 py-3 text-right font-medium text-foreground">
                            {formatNumber(b.parcel_count)}
                          </td>

                          <td className="num px-3 py-3 text-right font-semibold text-foreground">
                            {formatPkr(b.cod_total)}
                          </td>

                          <td className="num px-3 py-3 text-right text-muted-foreground">
                            {b.weight_total.toFixed(1)} kg
                          </td>

                          <td className="num px-3 py-3 text-right text-warning">
                            {formatPkr(b.charges_total)}
                          </td>

                          <td className="px-3 py-3">
                            <div className="w-28 space-y-1">
                              <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                                <span>{deliveredPct}% delivered</span>
                                <span className="num">
                                  {b.delivered}/{b.parcel_count}
                                </span>
                              </div>
                              <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
                                <div
                                  className="h-full bg-success transition-all"
                                  style={{ width: `${deliveredPct}%` }}
                                />
                              </div>
                            </div>
                          </td>

                          <td className="px-3 py-3">
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10.5px] font-medium uppercase tracking-wider ${
                                b.status === "open"
                                  ? "border border-info/30 bg-info-soft text-info"
                                  : "border border-border bg-muted text-muted-foreground"
                              }`}
                            >
                              {b.status}
                            </span>
                          </td>

                          <td className="py-3 pl-3 pr-4 text-right">
                            <span className="inline-flex size-7 items-center justify-center rounded-md border text-muted-foreground hover:bg-accent hover:text-foreground">
                              <ExternalLink className="size-3.5" />
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <Pager
                page={page}
                pageSize={pageSize}
                total={data.total}
                onPage={(p) => setPage(p)}
              />
            </>
          )}
        </div>
      </Page>
    </AppShell>
  );
}
