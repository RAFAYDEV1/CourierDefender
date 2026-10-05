import { useState } from "react";
import { createFileRoute, Link, useNavigate, useParams } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Package,
  Truck,
  User,
  Phone,
  MapPin,
  Clock,
  CheckCircle2,
  AlertCircle,
  Copy,
  Check,
  Edit,
  ShieldCheck,
  Send,
  Loader2,
  Undo2,
} from "lucide-react";
import { getParcel, changeParcelStatus, recordReturn } from "@/lib/ops.functions";
import { AppShell } from "@/components/ops/AppShell";
import { Page, PageHeader, EmptyState, ErrorState, TableSkeleton } from "@/components/ops/Page";
import { StatusBadge, PaymentBadge } from "@/components/ops/StatusBadge";
import { formatPkr, formatDate, formatDateTime } from "@/lib/format";
import { useMe } from "@/lib/use-me";
import { NEXT_STATUSES, PARCEL_STATUS_META, type ParcelStatus } from "@/lib/status";
import { toast } from "sonner";

export const Route = createFileRoute("/parcels/$id")({
  component: ParcelDetailPage,
});

function ParcelDetailPage() {
  const { id } = useParams({ from: "/parcels/$id" });
  const qc = useQueryClient();
  const { data: me } = useMe();

  const [dialogOpen, setDialogOpen] = useState(false);
  const [selectedStatus, setSelectedStatus] = useState<ParcelStatus | "">("");
  const [statusNote, setStatusNote] = useState("");
  const [copied, setCopied] = useState(false);

  // Return recording form state
  const [returnDialogOpen, setReturnDialogOpen] = useState(false);
  const [retCondition, setRetCondition] = useState<string>("unknown");
  const [retAction, setRetAction] = useState<string>("pending");
  const [retCodRecovered, setRetCodRecovered] = useState<string>("0");
  const [retReason, setRetReason] = useState("");
  const [retNotes, setRetNotes] = useState("");

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["parcel", id],
    queryFn: () => getParcel({ data: { id } }),
  });

  const updateMutation = useMutation({
    mutationFn: async ({ to, note }: { to: ParcelStatus; note?: string }) => {
      return changeParcelStatus({ data: { id, to, note } });
    },
    onSuccess: () => {
      toast.success("Parcel status updated successfully");
      qc.invalidateQueries({ queryKey: ["parcel", id] });
      qc.invalidateQueries({ queryKey: ["parcels"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      setDialogOpen(false);
      setSelectedStatus("");
      setStatusNote("");
    },
    onError: (err: any) => {
      toast.error(err.message || "Failed to update parcel status");
    },
  });

  const returnMutation = useMutation({
    mutationFn: () =>
      recordReturn({
        data: {
          parcel_id: id,
          reason: retReason.trim() || undefined,
          condition: retCondition as any,
          action: retAction as any,
          cod_recovered: parseFloat(retCodRecovered) || 0,
          ...(retNotes.trim() ? { notes: retNotes.trim() } : {}),
        },
      }),
    onSuccess: () => {
      toast.success("Return recorded successfully");
      qc.invalidateQueries({ queryKey: ["parcel", id] });
      qc.invalidateQueries({ queryKey: ["returns"] });
      qc.invalidateQueries({ queryKey: ["reconciliation"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      setReturnDialogOpen(false);
    },
    onError: (err: any) => toast.error(err.message || "Failed to record return"),
  });

  const parcel = data?.parcel;
  const history = data?.history ?? [];
  const nextAllowed = parcel ? NEXT_STATUSES[parcel.status as ParcelStatus] || [] : [];

  const copyTracking = () => {
    if (parcel?.tracking_number) {
      navigator.clipboard.writeText(parcel.tracking_number);
      setCopied(true);
      toast.success("Copied tracking number");
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleStatusSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStatus) return;
    const trimmedNote = statusNote.trim();
    updateMutation.mutate({
      to: selectedStatus as ParcelStatus,
      ...(trimmedNote ? { note: trimmedNote } : {}),
    });
  };

  return (
    <AppShell>
      <Page>
        <div className="mb-4">
          <Link
            to="/parcels"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
          >
            <ArrowLeft className="size-3.5" />
            <span>Back to Parcels list</span>
          </Link>
        </div>

        {isLoading && <TableSkeleton rows={8} cols={4} />}

        {isError && (
          <ErrorState
            message={error instanceof Error ? error.message : "Failed to load parcel details."}
            onRetry={() => refetch()}
          />
        )}

        {!isLoading && !parcel && (
          <EmptyState
            icon={Package}
            title="Parcel not found"
            description="The requested parcel could not be located in the database."
            action={
              <Link
                to="/parcels"
                className="rounded-md border bg-surface px-3 py-1.5 text-xs font-medium hover:bg-accent"
              >
                Return to Parcels
              </Link>
            }
          />
        )}

        {parcel && (
          <>
            <PageHeader
              eyebrow="Parcel Telemetry & Audit Log"
              title={
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="font-mono">{parcel.parcel_no}</span>
                  <StatusBadge status={parcel.status as ParcelStatus} />
                  <PaymentBadge status={parcel.payment_status} />
                </div>
              }
              description={
                <span>
                  Order #{parcel.orders?.order_no} · Created on {formatDateTime(parcel.created_at)}
                </span>
              }
              actions={
                <div className="flex items-center gap-2">
                  {me?.canWrite &&
                    ["returned", "return_in_transit", "delivery_failed"].includes(parcel.status) && (
                      <button
                        onClick={() => setReturnDialogOpen(true)}
                        className="inline-flex items-center gap-1.5 rounded-md border border-warning/40 bg-warning-soft px-3 py-1.5 text-xs font-medium text-warning hover:bg-warning/20 transition-colors"
                      >
                        <Undo2 className="size-3.5" />
                        <span>Record Return</span>
                      </button>
                    )}
                  {me?.canWrite ? (
                    nextAllowed.length > 0 ? (
                      <button
                        onClick={() => {
                          setSelectedStatus(nextAllowed[0] || "");
                          setDialogOpen(true);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90 transition-colors shadow-xs"
                      >
                        <Edit className="size-3.5" />
                        <span>Update Status</span>
                      </button>
                    ) : (
                      <span className="rounded border bg-muted px-2.5 py-1 text-xs text-muted-foreground">
                        Terminal Status (No further transitions)
                      </span>
                    )
                  ) : (
                    <span className="rounded border border-warning/30 bg-warning-soft px-2.5 py-1 text-xs text-warning">
                      Read-only Viewer
                    </span>
                  )}
                </div>
              }
            />

            {/* Main Details Grid */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
              {/* Left 2 Cols: Timeline & History */}
              <div className="space-y-6 lg:col-span-2">
                {/* Progress Pipeline */}
                <div className="rounded-lg border bg-surface p-5 shadow-panel">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-4">
                    Lifecycle Pipeline
                  </h3>

                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {[
                      {
                        label: "Pre-Dispatch",
                        active: ["pending", "ready_for_dispatch"].includes(parcel.status),
                        done: !["pending", "ready_for_dispatch"].includes(parcel.status),
                      },
                      {
                        label: "In Transit",
                        active: ["dispatched", "in_transit", "out_for_delivery"].includes(
                          parcel.status,
                        ),
                        done: [
                          "delivered",
                          "returned",
                          "return_in_transit",
                          "return_received",
                          "return_missing",
                        ].includes(parcel.status),
                      },
                      {
                        label: "Out for Delivery",
                        active: parcel.status === "out_for_delivery",
                        done: ["delivered", "returned", "return_received"].includes(parcel.status),
                      },
                      {
                        label:
                          parcel.status === "delivered"
                            ? "Delivered"
                            : ["returned", "return_in_transit", "return_received"].includes(
                                  parcel.status,
                                )
                              ? "Returned"
                              : parcel.status === "delivery_failed"
                                ? "Failed"
                                : "Completion",
                        active: ["delivered", "returned", "return_received"].includes(
                          parcel.status,
                        ),
                        done: parcel.status === "delivered" || parcel.status === "return_received",
                      },
                    ].map((step, idx) => (
                      <div
                        key={idx}
                        className={`rounded-md border p-2.5 text-xs transition-colors ${
                          step.active
                            ? "border-primary bg-primary/5 font-semibold text-primary"
                            : step.done
                              ? "border-success/30 bg-success-soft text-success"
                              : "border-border bg-muted/30 text-muted-foreground"
                        }`}
                      >
                        <div className="flex items-center gap-1.5">
                          {step.done ? (
                            <CheckCircle2 className="size-3.5" />
                          ) : step.active ? (
                            <Clock className="size-3.5 animate-pulse" />
                          ) : (
                            <div className="size-2 rounded-full bg-muted-foreground/40" />
                          )}
                          <span className="truncate">{step.label}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Audit History Timeline */}
                <div className="rounded-lg border bg-surface p-5 shadow-panel">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Status Change History & Audit Log
                    </h3>
                    <span className="num font-mono text-xs text-muted-foreground">
                      {history.length} event{history.length === 1 ? "" : "s"}
                    </span>
                  </div>

                  {history.length === 0 ? (
                    <div className="py-8 text-center text-xs text-muted-foreground">
                      No status transitions recorded yet.
                    </div>
                  ) : (
                    <div className="relative pl-6 space-y-6 before:absolute before:bottom-2 before:left-[11px] before:top-2 before:w-0.5 before:bg-border">
                      {history.map((h, i) => (
                        <div key={h.id || i} className="relative group">
                          {/* Dot */}
                          <div className="absolute -left-6 top-1 flex size-5 items-center justify-center rounded-full bg-surface border-2 border-primary">
                            <div className="size-1.5 rounded-full bg-primary" />
                          </div>

                          <div className="rounded-md border bg-muted/20 p-3 text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                {h.from_status && (
                                  <>
                                    <StatusBadge status={h.from_status as ParcelStatus} />
                                    <span className="text-muted-foreground">→</span>
                                  </>
                                )}
                                <StatusBadge status={h.to_status as ParcelStatus} />
                              </div>
                              <span className="num font-mono text-[11px] text-muted-foreground">
                                {formatDateTime(h.created_at)}
                              </span>
                            </div>

                            <div className="mt-2 flex items-center justify-between text-[11px] text-muted-foreground">
                              <div className="flex items-center gap-1.5">
                                <ShieldCheck className="size-3 text-primary" />
                                <span>
                                  Recorded by:{" "}
                                  <strong className="text-foreground">
                                    {h.changed_by_name || "System"}
                                  </strong>
                                </span>
                              </div>
                            </div>

                            {h.note && (
                              <div className="mt-2 rounded bg-surface border px-2.5 py-1.5 text-xs text-foreground italic">
                                “{h.note}”
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Right Column: Customer, Courier & Financial Cards */}
              <div className="space-y-4">
                {/* Courier & Tracking Card */}
                <div className="rounded-lg border bg-surface p-4 shadow-panel space-y-3">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground border-b pb-2">
                    <Truck className="size-3.5" />
                    <span>Courier & Handoff</span>
                  </div>

                  <div className="text-xs space-y-2">
                    <div>
                      <div className="text-[10px] text-muted-foreground">Assigned Carrier</div>
                      <div className="font-semibold text-foreground text-sm mt-0.5">
                        {parcel.couriers?.name || "Unassigned"}
                        {parcel.couriers?.code && (
                          <span className="ml-1.5 font-mono text-xs rounded bg-muted px-1.5 py-0.2 border">
                            {parcel.couriers.code}
                          </span>
                        )}
                      </div>
                    </div>

                    <div>
                      <div className="text-[10px] text-muted-foreground">Tracking Number</div>
                      {parcel.tracking_number ? (
                        <div className="flex items-center justify-between font-mono font-bold text-foreground mt-0.5">
                          <span>{parcel.tracking_number}</span>
                          <button
                            onClick={copyTracking}
                            className="rounded p-1 hover:bg-accent text-muted-foreground hover:text-foreground"
                            title="Copy tracking"
                          >
                            {copied ? (
                              <Check className="size-3.5 text-success" />
                            ) : (
                              <Copy className="size-3.5" />
                            )}
                          </button>
                        </div>
                      ) : (
                        <span className="text-muted-foreground italic">Not assigned yet</span>
                      )}
                    </div>

                    {parcel.dispatch_batches && (
                      <div>
                        <div className="text-[10px] text-muted-foreground">Dispatch Batch</div>
                        <Link
                          to="/dispatches/$id"
                          params={{ id: parcel.dispatch_batches.id }}
                          className="font-mono text-primary font-semibold hover:underline mt-0.5 inline-block"
                        >
                          {parcel.dispatch_batches.batch_no}
                        </Link>
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-2 pt-2 border-t">
                      <div>
                        <div className="text-[10px] text-muted-foreground">Dispatched Date</div>
                        <div className="font-medium text-foreground">
                          {formatDate(parcel.dispatched_at)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-muted-foreground">Expected Date</div>
                        <div className="font-medium text-foreground">
                          {formatDate(parcel.expected_delivery_date)}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Customer Details Card */}
                <div className="rounded-lg border bg-surface p-4 shadow-panel space-y-3">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground border-b pb-2">
                    <User className="size-3.5" />
                    <span>Customer & Delivery</span>
                  </div>

                  <div className="text-xs space-y-2">
                    <div>
                      <div className="text-[10px] text-muted-foreground">Recipient Name</div>
                      <div className="font-semibold text-foreground text-sm mt-0.5">
                        {parcel.orders?.customer_name || "—"}
                      </div>
                    </div>

                    <div>
                      <div className="text-[10px] text-muted-foreground">Contact Phone</div>
                      <div className="flex items-center gap-1.5 font-mono text-foreground mt-0.5">
                        <Phone className="size-3 text-muted-foreground" />
                        <span>{parcel.orders?.customer_phone || "—"}</span>
                      </div>
                    </div>

                    <div>
                      <div className="text-[10px] text-muted-foreground">Delivery Destination</div>
                      <div className="flex items-start gap-1.5 text-foreground mt-0.5">
                        <MapPin className="size-3 text-muted-foreground shrink-0 mt-0.5" />
                        <div>
                          <div>{parcel.orders?.customer_address || "—"}</div>
                          {parcel.orders?.city && (
                            <span className="font-semibold text-primary">{parcel.orders.city}</span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Financials & Order Card */}
                <div className="rounded-lg border bg-surface p-4 shadow-panel space-y-3">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground border-b pb-2">
                    <Package className="size-3.5" />
                    <span>Financials & Order</span>
                  </div>

                  <div className="text-xs space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">Order Value</span>
                      <span className="num font-semibold text-foreground">
                        {formatPkr(parcel.orders?.total_amount)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">COD to Collect</span>
                      <span className="num font-bold text-success text-sm">
                        {formatPkr(parcel.cod_amount)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">Courier Charges</span>
                      <span className="num font-medium text-warning">
                        {formatPkr(parcel.courier_charges)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between border-t pt-2">
                      <span className="text-muted-foreground">Weight & Pieces</span>
                      <span className="num text-foreground">
                        {parcel.weight_kg} kg · {parcel.item_count} item
                        {parcel.item_count > 1 ? "s" : ""}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Status Update Dialog */}
            {dialogOpen && (
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/40 backdrop-blur-xs p-4">
                <div className="w-full max-w-md rounded-lg border bg-surface p-5 shadow-raised">
                  <div className="mb-4">
                    <h2 className="text-base font-semibold text-foreground">
                      Update Parcel Status
                    </h2>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Transitioning{" "}
                      <span className="font-mono font-semibold">{parcel.parcel_no}</span> from{" "}
                      <span className="font-semibold">
                        {PARCEL_STATUS_META[parcel.status as ParcelStatus]?.label}
                      </span>
                    </p>
                  </div>

                  <form onSubmit={handleStatusSubmit} className="space-y-4">
                    <div>
                      <label className="block text-xs font-medium text-foreground mb-1.5">
                        Target Status
                      </label>
                      <select
                        required
                        value={selectedStatus}
                        onChange={(e) => setSelectedStatus(e.target.value as ParcelStatus)}
                        className="h-9 w-full rounded-md border bg-surface px-3 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {nextAllowed.map((st) => (
                          <option key={st} value={st}>
                            {PARCEL_STATUS_META[st]?.label} ({PARCEL_STATUS_META[st]?.glyph})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-foreground mb-1.5">
                        Audit Note (Optional)
                      </label>
                      <textarea
                        rows={3}
                        value={statusNote}
                        onChange={(e) => setStatusNote(e.target.value)}
                        placeholder="e.g. Returned to warehouse hub; customer requested re-attempt..."
                        className="w-full rounded-md border bg-surface p-2.5 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      />
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-2 border-t">
                      <button
                        type="button"
                        onClick={() => setDialogOpen(false)}
                        className="rounded-md border px-3 py-1.5 text-xs font-medium text-foreground hover:bg-accent"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={updateMutation.isPending || !selectedStatus}
                        className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50 shadow-xs"
                      >
                        {updateMutation.isPending ? (
                          <>
                            <Loader2 className="size-3.5 animate-spin" />
                            <span>Saving...</span>
                          </>
                        ) : (
                          <>
                            <Check className="size-3.5" />
                            <span>Confirm Status Change</span>
                          </>
                        )}
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            )}

            {/* Record Return Dialog */}
            {returnDialogOpen && (
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/40 backdrop-blur-xs p-4">
                <div className="w-full max-w-md rounded-lg border bg-surface p-5 shadow-raised">
                  <div className="mb-4">
                    <h2 className="text-base font-semibold text-foreground flex items-center gap-2">
                      <Undo2 className="size-4 text-warning" /> Record Return
                    </h2>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Log condition and COD recovery for{" "}
                      <span className="font-mono font-semibold">{parcel.parcel_no}</span>
                    </p>
                  </div>
                  <form
                    onSubmit={(e) => { e.preventDefault(); returnMutation.mutate(); }}
                    className="space-y-3"
                  >
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-foreground mb-1.5">Return Condition</label>
                        <select value={retCondition} onChange={(e) => setRetCondition(e.target.value)}
                          className="h-9 w-full rounded-md border bg-surface px-3 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                          {(["resaleable","damaged","missing_items","refused","unknown"] as const).map((c) => (
                            <option key={c} value={c}>{{ resaleable:"Resaleable", damaged:"Damaged", missing_items:"Missing items", refused:"Refused", unknown:"Unknown" }[c]}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-foreground mb-1.5">Action Taken</label>
                        <select value={retAction} onChange={(e) => setRetAction(e.target.value)}
                          className="h-9 w-full rounded-md border bg-surface px-3 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                          {(["restock","discard","reship","pending"] as const).map((a) => (
                            <option key={a} value={a}>{{ restock:"Restock", discard:"Discard", reship:"Re-ship", pending:"Pending" }[a]}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-foreground mb-1.5">
                        COD Recovered <span className="text-muted-foreground">(Original: {formatPkr(parcel.cod_amount)})</span>
                      </label>
                      <div className="relative">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">Rs.</span>
                        <input type="number" min={0} max={parcel.cod_amount} step="0.01"
                          value={retCodRecovered}
                          onChange={(e) => setRetCodRecovered(e.target.value)}
                          className="h-9 w-full rounded-md border bg-surface pl-9 pr-3 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-foreground mb-1.5">Return Reason (optional)</label>
                      <input type="text" value={retReason} onChange={(e) => setRetReason(e.target.value)}
                        placeholder="e.g. Customer refused delivery"
                        className="h-9 w-full rounded-md border bg-surface px-3 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-foreground mb-1.5">Notes (optional)</label>
                      <textarea rows={2} value={retNotes} onChange={(e) => setRetNotes(e.target.value)}
                        placeholder="Additional notes…"
                        className="w-full rounded-md border bg-surface p-2.5 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
                    </div>
                    <div className="flex items-center justify-end gap-2 pt-2 border-t">
                      <button type="button" onClick={() => setReturnDialogOpen(false)}
                        className="rounded-md border px-3 py-1.5 text-xs font-medium text-foreground hover:bg-accent">Cancel</button>
                      <button type="submit" disabled={returnMutation.isPending}
                        className="inline-flex items-center gap-1.5 rounded-md bg-warning px-3 py-1.5 text-xs font-medium text-warning-foreground hover:bg-warning/90 disabled:opacity-50 shadow-xs">
                        {returnMutation.isPending
                          ? <><Loader2 className="size-3.5 animate-spin" /><span>Recording...</span></>
                          : <><Check className="size-3.5" /><span>Record Return</span></>}
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            )}
          </>
        )}
      </Page>
    </AppShell>
  );
}
