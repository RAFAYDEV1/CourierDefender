import { useState, useMemo } from "react";
import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Truck,
  Package,
  Calendar,
  Check,
  Search,
  Loader2,
  ShieldAlert,
  AlertCircle,
} from "lucide-react";
import { listReadyParcels, listCouriers, createDispatch } from "@/lib/ops.functions";
import { AppShell } from "@/components/ops/AppShell";
import { Page, PageHeader, EmptyState, ErrorState, TableSkeleton } from "@/components/ops/Page";
import { formatPkr } from "@/lib/format";
import { useMe } from "@/lib/use-me";
import { toast } from "sonner";

export const Route = createFileRoute("/dispatches/new")({
  head: () => ({
    meta: [
      { title: "New dispatch — Parcelo" },
      { name: "description", content: "Create a new courier dispatch batch." },
      { property: "og:title", content: "New dispatch — Parcelo" },
      { property: "og:description", content: "Create a new courier dispatch batch." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: NewDispatchPage,
});

function NewDispatchPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data: me } = useMe();

  const [selectedCourier, setSelectedCourier] = useState<string>("");
  const [dispatchDate, setDispatchDate] = useState<string>(new Date().toISOString().split("T")[0]!);
  const [notes, setNotes] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [searchFilter, setSearchFilter] = useState("");

  const { data: couriers, isLoading: couriersLoading } = useQuery({
    queryKey: ["couriers"],
    queryFn: () => listCouriers(),
  });

  const { data: readyParcels, isLoading: parcelsLoading } = useQuery({
    queryKey: ["ready-parcels"],
    queryFn: () => listReadyParcels(),
  });

  const activeCouriers = useMemo(
    () => couriers?.filter((c) => c.status === "active") ?? [],
    [couriers],
  );

  const filteredParcels = useMemo(() => {
    if (!readyParcels) return [];
    if (!searchFilter.trim()) return readyParcels;
    const q = searchFilter.toLowerCase();
    return readyParcels.filter(
      (p: any) =>
        p.parcel_no.toLowerCase().includes(q) ||
        p.orders?.order_no.toLowerCase().includes(q) ||
        p.orders?.customer_name.toLowerCase().includes(q) ||
        (p.orders?.city && p.orders.city.toLowerCase().includes(q)),
    );
  }, [readyParcels, searchFilter]);

  const toggleSelectAll = () => {
    if (selectedIds.size === filteredParcels.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredParcels.map((p: any) => p.id)));
    }
  };

  const toggleSelectOne = (id: string) => {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedIds(next);
  };

  // Summaries
  const selectedSummary = useMemo(() => {
    if (!readyParcels) return { count: 0, cod: 0, weight: 0 };
    const selected = readyParcels.filter((p: any) => selectedIds.has(p.id));
    return {
      count: selected.length,
      cod: selected.reduce((sum: number, p: any) => sum + Number(p.cod_amount || 0), 0),
      weight: selected.reduce((sum: number, p: any) => sum + Number(p.weight_kg || 0), 0),
    };
  }, [readyParcels, selectedIds]);

  const createMutation = useMutation({
    mutationFn: async () => {
      if (!selectedCourier) throw new Error("Please select a courier.");
      if (selectedIds.size === 0) throw new Error("Please select at least one parcel.");
      return createDispatch({
        data: {
          courier: selectedCourier,
          parcels: Array.from(selectedIds),
          date: dispatchDate,
          notes: notes.trim() || undefined,
        },
      });
    },
    onSuccess: (res) => {
      toast.success("Dispatch batch created successfully!");
      qc.invalidateQueries({ queryKey: ["dispatches"] });
      qc.invalidateQueries({ queryKey: ["ready-parcels"] });
      qc.invalidateQueries({ queryKey: ["parcels"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      (navigate as any)({ to: "/dispatches/$id", params: { id: res.id } });
    },
    onError: (err: any) => {
      toast.error(err.message || "Failed to create dispatch batch.");
    },
  });

  if (me && !me.canWrite) {
    return (
      <AppShell>
        <Page>
          <div className="rounded-lg border border-warning/30 bg-warning-soft p-6 text-center">
            <ShieldAlert className="mx-auto size-8 text-warning mb-2" />
            <h2 className="text-base font-semibold text-warning">Permission Required</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Your account has read-only Viewer access. Only Operations Managers and Warehouse Staff
              can create dispatch batches.
            </p>
            <div className="mt-4">
              <Link to="/dispatches" className="text-xs font-medium underline">
                Return to Dispatches
              </Link>
            </div>
          </div>
        </Page>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <Page>
        <div className="mb-4">
          <Link
            to="/dispatches"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
          >
            <ArrowLeft className="size-3.5" />
            <span>Back to Dispatches</span>
          </Link>
        </div>

        <PageHeader
          eyebrow="Carrier Manifest Creation"
          title="Create Dispatch Batch"
          description="Select an active carrier partner and assign pending shipments into a consolidated manifest"
        />

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          {/* Left Column: Courier & Dispatch Config */}
          <div className="space-y-4">
            <div className="rounded-lg border bg-surface p-5 shadow-panel space-y-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground border-b pb-2">
                1. Manifest Parameters
              </h3>

              <div>
                <label className="block text-xs font-medium text-foreground mb-1.5">
                  Select Carrier Partner <span className="text-danger">*</span>
                </label>
                <select
                  required
                  value={selectedCourier}
                  onChange={(e) => setSelectedCourier(e.target.value)}
                  className="h-9 w-full rounded-md border bg-surface px-3 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="">-- Choose Active Courier --</option>
                  {activeCouriers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.code})
                    </option>
                  ))}
                </select>
                {activeCouriers.length === 0 && !couriersLoading && (
                  <p className="text-[11px] text-danger mt-1">
                    No active couriers found. Activate a courier first.
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-foreground mb-1.5">
                  Dispatch Date <span className="text-danger">*</span>
                </label>
                <input
                  type="date"
                  required
                  value={dispatchDate}
                  onChange={(e) => setDispatchDate(e.target.value)}
                  className="h-9 w-full rounded-md border bg-surface px-3 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-foreground mb-1.5">
                  Manifest Notes (Optional)
                </label>
                <textarea
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="e.g. Morning van pickup, booked via TCS corporate account..."
                  className="w-full rounded-md border bg-surface p-2.5 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>
            </div>

            {/* Summary Box */}
            <div className="rounded-lg border bg-surface p-5 shadow-panel space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground border-b pb-2">
                Batch Summary
              </h3>

              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Selected Shipments</span>
                  <span className="num font-bold text-foreground text-sm">
                    {selectedSummary.count} parcels
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Total COD Value</span>
                  <span className="num font-bold text-success text-sm">
                    {formatPkr(selectedSummary.cod)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Consolidated Weight</span>
                  <span className="num font-medium text-foreground">
                    {selectedSummary.weight.toFixed(2)} kg
                  </span>
                </div>
              </div>

              <div className="pt-3 border-t">
                <button
                  type="button"
                  disabled={
                    createMutation.isPending || !selectedCourier || selectedSummary.count === 0
                  }
                  onClick={() => createMutation.mutate()}
                  className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-md bg-primary px-4 text-xs font-semibold text-primary-foreground hover:bg-primary/90 transition-colors disabled:opacity-50 shadow-xs"
                >
                  {createMutation.isPending ? (
                    <>
                      <Loader2 className="size-4 animate-spin" />
                      <span>Creating Batch...</span>
                    </>
                  ) : (
                    <>
                      <Truck className="size-4" />
                      <span>Create Batch & Dispatch {selectedSummary.count} Parcels</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>

          {/* Right 2 Columns: Ready Parcels Selection */}
          <div className="space-y-4 lg:col-span-2">
            <div className="rounded-lg border bg-surface p-5 shadow-panel">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b pb-4 mb-4">
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    2. Select Ready Parcels
                  </h3>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Parcels in <span className="font-semibold text-foreground">pending</span> or{" "}
                    <span className="font-semibold text-foreground">ready_for_dispatch</span> status
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={toggleSelectAll}
                    disabled={filteredParcels.length === 0}
                    className="rounded-md border px-2.5 py-1 text-xs font-medium hover:bg-accent disabled:opacity-40"
                  >
                    {selectedIds.size === filteredParcels.length && filteredParcels.length > 0
                      ? "Deselect All"
                      : "Select All"}
                  </button>
                </div>
              </div>

              {/* Quick Search */}
              <div className="relative mb-3">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
                <input
                  type="text"
                  value={searchFilter}
                  onChange={(e) => setSearchFilter(e.target.value)}
                  placeholder="Filter ready parcels by parcel #, customer, order #, city..."
                  className="h-8 w-full rounded-md border bg-surface pl-8 pr-3 text-xs placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>

              {/* Ready Parcels Table */}
              {parcelsLoading && <TableSkeleton rows={6} cols={5} />}

              {!parcelsLoading && filteredParcels.length === 0 && (
                <div className="py-12 text-center text-xs text-muted-foreground">
                  <Package className="mx-auto size-8 text-muted-foreground/40 mb-2" />
                  <div>No parcels currently ready for dispatch.</div>
                </div>
              )}

              {!parcelsLoading && filteredParcels.length > 0 && (
                <div className="max-h-[500px] overflow-y-auto divide-y border rounded-md">
                  {filteredParcels.map((p: any) => {
                    const isSelected = selectedIds.has(p.id);
                    return (
                      <div
                        key={p.id}
                        onClick={() => toggleSelectOne(p.id)}
                        className={`flex items-center justify-between gap-3 p-3 text-xs cursor-pointer transition-colors ${
                          isSelected ? "bg-primary/5" : "hover:bg-accent/40"
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => {}} // controlled by wrapper click
                            className="size-4 rounded border-border text-primary focus:ring-primary pointer-events-none"
                          />
                          <div>
                            <div className="num font-mono font-semibold text-foreground">
                              {p.parcel_no}
                            </div>
                            <div className="text-[11px] text-muted-foreground">
                              Order #{p.orders?.order_no} · {p.orders?.customer_name}
                              {p.orders?.city && <span> ({p.orders.city})</span>}
                            </div>
                          </div>
                        </div>

                        <div className="text-right">
                          <div className="num font-semibold text-foreground">
                            {formatPkr(p.cod_amount)}
                          </div>
                          <div className="text-[10px] text-muted-foreground">{p.weight_kg} kg</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      </Page>
    </AppShell>
  );
}
