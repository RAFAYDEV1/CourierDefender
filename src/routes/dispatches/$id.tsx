import { createFileRoute, Link, useParams } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useMe } from "@/lib/use-me";
import {
  ArrowLeft,
  Truck,
  Printer,
  Package,
  Calendar,
  ExternalLink,
  CheckCircle2,
  AlertCircle,
  FileText,
} from "lucide-react";
import { getDispatch, listParcels, closeDispatch } from "@/lib/ops.functions";
import { AppShell } from "@/components/ops/AppShell";
import { Page, PageHeader, EmptyState, ErrorState, TableSkeleton } from "@/components/ops/Page";
import { StatusBadge, PaymentBadge } from "@/components/ops/StatusBadge";
import { formatPkr, formatDate, formatDateTime, formatNumber } from "@/lib/format";
import { type ParcelStatus } from "@/lib/status";

export const Route = createFileRoute("/dispatches/$id")({
  head: () => ({
    meta: [
      { title: "Dispatch batch — Parcelo" },
      { name: "description", content: "Dispatch batch details and parcels." },
      { property: "og:title", content: "Dispatch batch — Parcelo" },
      { property: "og:description", content: "Dispatch batch details and parcels." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: DispatchDetailPage,
});

function DispatchDetailPage() {
  const { id } = useParams({ from: "/dispatches/$id" });
  const qc = useQueryClient();
  const { data: me } = useMe();
  const close = useMutation({
    mutationFn: () => closeDispatch({ data: { id } }),
    onSuccess: () => {
      toast.success("Batch closed");
      qc.invalidateQueries({ queryKey: ["dispatch", id] });
      qc.invalidateQueries({ queryKey: ["dispatches"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const {
    data: batch,
    isLoading: batchLoading,
    isError: batchError,
    error,
  } = useQuery({
    queryKey: ["dispatch", id],
    queryFn: () => getDispatch({ data: { id } }),
  });

  const { data: parcelsData, isLoading: parcelsLoading } = useQuery({
    queryKey: ["dispatch-parcels", id],
    queryFn: () => listParcels({ data: { batch: id, pageSize: 100 } }),
    enabled: Boolean(id),
  });

  const handlePrint = () => {
    window.print();
  };

  const parcels = parcelsData?.rows ?? [];
  const totalCod = parcels.reduce((sum, p) => sum + Number(p.cod_amount || 0), 0);
  const totalWeight = parcels.reduce((sum, p) => sum + Number(p.weight_kg || 0), 0);
  const totalCharges = parcels.reduce((sum, p) => sum + Number(p.courier_charges || 0), 0);
  const deliveredCount = parcels.filter((p) => p.status === "delivered").length;
  const inFlightCount = parcels.filter((p) =>
    ["dispatched", "in_transit", "out_for_delivery"].includes(p.status),
  ).length;

  return (
    <AppShell>
      <Page className="print:p-0 print:m-0">
        <div className="mb-4 print:hidden">
          <Link
            to="/dispatches"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
          >
            <ArrowLeft className="size-3.5" />
            <span>Back to Dispatches</span>
          </Link>
        </div>

        {batchLoading && <TableSkeleton rows={8} cols={5} />}

        {batchError && (
          <ErrorState
            message={error instanceof Error ? error.message : "Failed to load dispatch batch."}
          />
        )}

        {!batchLoading && !batch && (
          <EmptyState
            icon={Truck}
            title="Dispatch batch not found"
            description="The requested batch could not be found."
          />
        )}

        {batch && (
          <div className="space-y-6">
            <PageHeader
              eyebrow="Carrier Manifest Record"
              title={
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="font-mono">{batch.batch_no}</span>
                  <span className="rounded bg-muted px-2 py-0.5 font-mono text-xs font-bold border">
                    {batch.couriers?.name} ({batch.couriers?.code})
                  </span>
                  <span
                    className={`rounded px-2 py-0.5 text-xs font-medium uppercase tracking-wider ${
                      batch.status === "open"
                        ? "border border-info/30 bg-info-soft text-info"
                        : "border border-border bg-muted text-muted-foreground"
                    }`}
                  >
                    {batch.status}
                  </span>
                </div>
              }
              description={
                <span>
                  Dispatched on {formatDate(batch.dispatch_date)} · Created{" "}
                  {formatDateTime(batch.created_at)}
                </span>
              }
              actions={
                <div className="flex gap-2 print:hidden">
                {me?.canWrite && batch.status === "open" && (
                  <button
                    disabled={close.isPending}
                    onClick={() => confirm("Close this batch? This cannot be reopened.") && close.mutate()}
                    className="inline-flex items-center gap-1.5 rounded-md border bg-surface px-3 py-1.5 text-xs font-medium hover:bg-accent disabled:opacity-50"
                  >
                    <span>Close batch</span>
                  </button>
                )}
                <button
                  onClick={handlePrint}
                  className="print:hidden inline-flex items-center gap-1.5 rounded-md border bg-surface px-3 py-1.5 text-xs font-medium text-foreground hover:bg-accent transition-colors shadow-xs"
                >
                  <Printer className="size-3.5" />
                  <span>Print Manifest</span>
                </button>
                </div>
              }
            />

            {/* Metrics Breakdown Cards */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 print:grid-cols-4">
              <div className="rounded-lg border bg-surface p-4 shadow-panel">
                <div className="text-xs text-muted-foreground">Total Shipments</div>
                <div className="mt-1 num text-xl font-bold text-foreground">
                  {parcels.length} parcels
                </div>
                <div className="mt-1 text-[11px] text-muted-foreground">
                  <span className="text-success font-medium">{deliveredCount}</span> delivered ·{" "}
                  <span className="text-info font-medium">{inFlightCount}</span> in-flight
                </div>
              </div>

              <div className="rounded-lg border bg-surface p-4 shadow-panel">
                <div className="text-xs text-muted-foreground">Total COD Value</div>
                <div className="mt-1 num text-xl font-bold text-success">{formatPkr(totalCod)}</div>
                <div className="mt-1 text-[11px] text-muted-foreground">Cash on delivery</div>
              </div>

              <div className="rounded-lg border bg-surface p-4 shadow-panel">
                <div className="text-xs text-muted-foreground">Consolidated Weight</div>
                <div className="mt-1 num text-xl font-bold text-foreground">
                  {totalWeight.toFixed(2)} kg
                </div>
                <div className="mt-1 text-[11px] text-muted-foreground">Gross parcel weight</div>
              </div>

              <div className="rounded-lg border bg-surface p-4 shadow-panel">
                <div className="text-xs text-muted-foreground">Total Courier Fees</div>
                <div className="mt-1 num text-xl font-bold text-warning">
                  {formatPkr(totalCharges)}
                </div>
                <div className="mt-1 text-[11px] text-muted-foreground">
                  Estimated carrier charges
                </div>
              </div>
            </div>

            {batch.notes && (
              <div className="rounded-md border bg-muted/20 p-3 text-xs">
                <span className="font-semibold text-foreground">Manifest Notes:</span> {batch.notes}
              </div>
            )}

            {/* Manifest Parcels Table */}
            <div className="data-panel">
              <div className="border-b px-4 py-3 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <FileText className="size-4 text-muted-foreground" />
                  <span className="text-xs font-semibold text-foreground uppercase tracking-wider">
                    Parcels in this Manifest
                  </span>
                </div>
                <span className="num text-xs font-mono text-muted-foreground">
                  {parcels.length} items
                </span>
              </div>

              {parcelsLoading && <TableSkeleton rows={6} cols={6} />}

              {!parcelsLoading && parcels.length === 0 && (
                <div className="py-8 text-center text-xs text-muted-foreground">
                  No parcels found in this batch.
                </div>
              )}

              {!parcelsLoading && parcels.length > 0 && (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b bg-muted/40 font-semibold text-muted-foreground">
                      <tr>
                        <th className="py-2.5 pl-4 pr-3">Parcel #</th>
                        <th className="px-3 py-2.5">Tracking #</th>
                        <th className="px-3 py-2.5">Order & Customer</th>
                        <th className="px-3 py-2.5">Destination City</th>
                        <th className="px-3 py-2.5 text-right">COD Amount</th>
                        <th className="px-3 py-2.5 text-right">Weight</th>
                        <th className="px-3 py-2.5">Status</th>
                        <th className="py-2.5 pl-3 pr-4 text-right print:hidden">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {parcels.map((p) => (
                        <tr key={p.id} className="hover:bg-accent/40 transition-colors">
                          <td className="py-2.5 pl-4 pr-3 font-mono font-medium text-foreground">
                            {p.parcel_no}
                          </td>
                          <td className="px-3 py-2.5 font-mono text-muted-foreground">
                            {p.tracking_number || "—"}
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="font-semibold text-foreground">{p.customer_name}</div>
                            <div className="text-[11px] text-muted-foreground font-mono">
                              #{p.order_no}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-foreground">{p.city || "—"}</td>
                          <td className="num px-3 py-2.5 text-right font-semibold text-foreground">
                            {formatPkr(p.cod_amount)}
                          </td>
                          <td className="num px-3 py-2.5 text-right text-muted-foreground">
                            {p.weight_kg} kg
                          </td>
                          <td className="px-3 py-2.5">
                            <StatusBadge status={p.status as ParcelStatus} />
                          </td>
                          <td className="py-2.5 pl-3 pr-4 text-right print:hidden">
                            <Link
                              to="/parcels/$id"
                              params={{ id: p.id }}
                              className="inline-flex size-6 items-center justify-center rounded border text-muted-foreground hover:bg-accent hover:text-foreground"
                              title="View Parcel Detail"
                            >
                              <ExternalLink className="size-3" />
                            </Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </Page>
    </AppShell>
  );
}
