import { useState, useMemo } from "react";
import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  Package,
  Search,
  Filter,
  X,
  ExternalLink,
  Copy,
  Check,
  Building2,
  Calendar,
  CreditCard,
  Plus,
  Download,
} from "lucide-react";
import { listParcels, listCouriers, exportParcelsCsv, type ParcelFilters } from "@/lib/ops.functions";
import { AppShell } from "@/components/ops/AppShell";
import {
  Page,
  PageHeader,
  EmptyState,
  ErrorState,
  TableSkeleton,
  Pager,
} from "@/components/ops/Page";
import { StatusBadge, PaymentBadge } from "@/components/ops/StatusBadge";
import { formatPkr, formatDate } from "@/lib/format";
import { useDebounced, useMe } from "@/lib/use-me";
import { PARCEL_STATUS_META, type ParcelStatus, type PaymentStatus } from "@/lib/status";
import { toast } from "sonner";

export const Route = createFileRoute("/parcels/")({
  head: () => ({
    meta: [
      { title: "Parcels — Parcelo" },
      { name: "description", content: "Search and track all parcels." },
      { property: "og:title", content: "Parcels — Parcelo" },
      { property: "og:description", content: "Search and track all parcels." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ParcelsPage,
});

type QuickFilter = "all" | "in_flight" | "delivered" | "exceptions" | "returns" | "pending";

const QUICK_STATUS_GROUPS: Record<QuickFilter, ParcelStatus[] | undefined> = {
  all: undefined,
  pending: ["pending", "ready_for_dispatch"],
  in_flight: ["dispatched", "in_transit", "out_for_delivery"],
  delivered: ["delivered"],
  exceptions: ["delivery_failed", "complaint_raised"],
  returns: ["returned", "return_in_transit", "return_received", "return_missing"],
};

function ParcelsPage() {
  const navigate = useNavigate();
  const { data: me } = useMe();

  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounced(search, 300);
  const [quickFilter, setQuickFilter] = useState<QuickFilter>("all");
  const [selectedCourier, setSelectedCourier] = useState<string>("");
  const [selectedPayment, setSelectedPayment] = useState<string>("");
  const [page, setPage] = useState(1);
  const pageSize = 25;
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Fetch Couriers list for dropdown
  const { data: couriers } = useQuery({
    queryKey: ["couriers"],
    queryFn: () => listCouriers(),
    staleTime: 60_000,
  });

  const queryFilters: ParcelFilters = useMemo(() => {
    const statuses = QUICK_STATUS_GROUPS[quickFilter];
    return {
      q: debouncedSearch.trim() || undefined,
      status: statuses,
      courier: selectedCourier || undefined,
      payment: selectedPayment ? [selectedPayment as PaymentStatus] : undefined,
      page,
      pageSize,
    };
  }, [debouncedSearch, quickFilter, selectedCourier, selectedPayment, page]);

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ["parcels", queryFilters],
    queryFn: () => listParcels({ data: queryFilters }),
    placeholderData: (prev) => prev,
  });

  const copyTracking = (tracking: string, e: React.MouseEvent) => {
    e.stopPropagation();
    navigator.clipboard.writeText(tracking);
    setCopiedId(tracking);
    toast.success(`Copied tracking number: ${tracking}`);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const exportCsv = async () => {
    try {
      const { page: _p, pageSize: _s, ...f } = queryFilters;
      const csv = await exportParcelsCsv({ data: f });
      const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `parcels-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Export failed");
    }
  };

  const resetFilters = () => {
    setSearch("");
    setQuickFilter("all");
    setSelectedCourier("");
    setSelectedPayment("");
    setPage(1);
  };

  const hasActiveFilters = Boolean(
    search || quickFilter !== "all" || selectedCourier || selectedPayment,
  );

  return (
    <AppShell>
      <Page>
        <PageHeader
          eyebrow="Tracking Telemetry"
          title="Parcels & Tracking"
          description="Real-time multi-carrier shipment monitoring, status updates, and lifecycle tracking"
          actions={
            <div className="flex gap-2">
              <button
                onClick={exportCsv}
                className="inline-flex items-center gap-1.5 rounded-md border bg-surface px-3 py-1.5 text-xs font-medium hover:bg-accent"
              >
                <Download className="size-3.5" />
                <span>Export CSV</span>
              </button>
              {me?.canWrite && (
                <>
                  <Link
                    to="/parcels/new"
                    className="inline-flex items-center gap-1.5 rounded-md border bg-surface px-3 py-1.5 text-xs font-medium hover:bg-accent"
                  >
                    <Plus className="size-3.5" />
                    <span>New Parcel</span>
                  </Link>
                  <Link
                    to="/dispatches/new"
                    className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90 transition-colors shadow-xs"
                  >
                    <Plus className="size-3.5" />
                    <span>Create Dispatch</span>
                  </Link>
                </>
              )}
            </div>
          }
        />

        {/* Filter Toolbar */}
        <div className="mb-4 space-y-3">
          {/* Quick Status Tabs */}
          <div className="flex flex-wrap items-center gap-1.5 border-b pb-3">
            {(
              [
                { id: "all", label: "All Parcels" },
                { id: "pending", label: "Pre-Dispatch" },
                { id: "in_flight", label: "In-Flight" },
                { id: "delivered", label: "Delivered" },
                { id: "exceptions", label: "Exceptions / Failed" },
                { id: "returns", label: "Returns Flow" },
              ] as const
            ).map((tab) => {
              const active = quickFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => {
                    setQuickFilter(tab.id);
                    setPage(1);
                  }}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    active
                      ? "bg-foreground text-background"
                      : "bg-surface text-muted-foreground hover:bg-accent hover:text-foreground border"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Search and Secondary Selectors */}
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
            {/* Search Input */}
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search parcel #, tracking #, order #, customer, phone..."
                className="h-9 w-full rounded-md border bg-surface pl-8 pr-8 text-xs placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              {search && (
                <button
                  onClick={() => setSearch("")}
                  className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>

            {/* Courier Filter */}
            <select
              value={selectedCourier}
              onChange={(e) => {
                setSelectedCourier(e.target.value);
                setPage(1);
              }}
              className="h-9 rounded-md border bg-surface px-3 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="">All Couriers</option>
              {couriers?.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.code})
                </option>
              ))}
            </select>

            {/* Payment Filter */}
            <select
              value={selectedPayment}
              onChange={(e) => {
                setSelectedPayment(e.target.value);
                setPage(1);
              }}
              className="h-9 rounded-md border bg-surface px-3 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="">All Payment Statuses</option>
              <option value="unpaid">Unpaid</option>
              <option value="paid">Paid</option>
              <option value="partially_paid">Partially Paid</option>
              <option value="disputed">Disputed</option>
            </select>

            {hasActiveFilters && (
              <button
                onClick={resetFilters}
                className="inline-flex h-9 items-center gap-1 rounded-md border border-dashed px-2.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <X className="size-3" />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>

        {/* Content Table */}
        <div className="data-panel">
          {isLoading && <TableSkeleton rows={10} cols={8} />}

          {isError && (
            <ErrorState
              message={error instanceof Error ? error.message : "Failed to load parcels."}
              onRetry={() => refetch()}
            />
          )}

          {data && data.rows.length === 0 && (
            <EmptyState
              icon={Package}
              title="No parcels match your filters"
              description="Try adjusting your search criteria, clearing selected statuses, or resetting the filters."
              action={
                hasActiveFilters ? (
                  <button
                    onClick={resetFilters}
                    className="rounded-md border bg-surface px-3 py-1.5 text-xs font-medium hover:bg-accent"
                  >
                    Reset all filters
                  </button>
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
                      <th className="py-2.5 pl-4 pr-3">Parcel #</th>
                      <th className="px-3 py-2.5">Order & Customer</th>
                      <th className="px-3 py-2.5">Courier & Tracking</th>
                      <th className="px-3 py-2.5 text-right">COD Amount</th>
                      <th className="px-3 py-2.5">Status</th>
                      <th className="px-3 py-2.5">Payment</th>
                      <th className="px-3 py-2.5">Timeline</th>
                      <th className="py-2.5 pl-3 pr-4 text-right">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {data.rows.map((row) => (
                      <tr
                        key={row.id}
                        onClick={() =>
                          (navigate as any)({ to: "/parcels/$id", params: { id: row.id } })
                        }
                        className="cursor-pointer hover:bg-accent/40 transition-colors"
                      >
                        {/* Parcel No */}
                        <td className="py-3 pl-4 pr-3 font-medium">
                          <div className="num font-mono text-[12px] font-semibold text-foreground">
                            {row.parcel_no}
                          </div>
                          {row.batch_no && (
                            <span className="text-[10px] text-muted-foreground font-mono">
                              {row.batch_no}
                            </span>
                          )}
                        </td>

                        {/* Customer & City */}
                        <td className="px-3 py-3">
                          <div className="font-semibold text-foreground truncate max-w-[180px]">
                            {row.customer_name}
                          </div>
                          <div className="text-[11px] text-muted-foreground flex items-center gap-1.5">
                            <span className="num font-mono">{row.order_no}</span>
                            {row.city && <span>· {row.city}</span>}
                          </div>
                        </td>

                        {/* Courier & Tracking */}
                        <td className="px-3 py-3">
                          <div className="flex items-center gap-1.5">
                            {row.courier_code ? (
                              <span className="rounded bg-muted px-1.5 py-0.2 font-mono text-[10px] font-bold border">
                                {row.courier_code}
                              </span>
                            ) : (
                              <span className="text-muted-foreground text-[11px] italic">
                                Unassigned
                              </span>
                            )}
                            {row.tracking_number && (
                              <button
                                onClick={(e) => copyTracking(row.tracking_number!, e)}
                                title="Click to copy tracking number"
                                className="group flex items-center gap-1 font-mono text-[11px] text-foreground hover:text-primary"
                              >
                                <span>{row.tracking_number}</span>
                                {copiedId === row.tracking_number ? (
                                  <Check className="size-3 text-success" />
                                ) : (
                                  <Copy className="size-3 text-muted-foreground group-hover:text-primary opacity-60" />
                                )}
                              </button>
                            )}
                          </div>
                          <div className="text-[10px] text-muted-foreground mt-0.5">
                            {row.weight_kg} kg · {row.item_count} item
                            {row.item_count > 1 ? "s" : ""}
                          </div>
                        </td>

                        {/* COD & Charges */}
                        <td className="num px-3 py-3 text-right">
                          <div className="font-semibold text-foreground">
                            {formatPkr(row.cod_amount)}
                          </div>
                          <div className="text-[10px] text-muted-foreground">
                            Fee: {formatPkr(row.courier_charges)}
                          </div>
                        </td>

                        {/* Status */}
                        <td className="px-3 py-3">
                          <StatusBadge status={row.status} />
                        </td>

                        {/* Payment */}
                        <td className="px-3 py-3">
                          <PaymentBadge status={row.payment_status} />
                        </td>

                        {/* Timeline / Dates */}
                        <td className="px-3 py-3 text-muted-foreground">
                          {row.delivered_at ? (
                            <div>
                              <span className="text-success font-medium">Delivered:</span>{" "}
                              {formatDate(row.delivered_at)}
                            </div>
                          ) : row.dispatched_at ? (
                            <div>
                              <span>Dispatched:</span> {formatDate(row.dispatched_at)}
                              {row.expected_delivery_date && (
                                <div className="text-[10px] text-muted-foreground/80">
                                  Est: {formatDate(row.expected_delivery_date)}
                                </div>
                              )}
                            </div>
                          ) : (
                            <div>Created: {formatDate(row.created_at)}</div>
                          )}
                        </td>

                        {/* Actions */}
                        <td className="py-3 pl-3 pr-4 text-right">
                          <span className="inline-flex size-7 items-center justify-center rounded-md border text-muted-foreground hover:bg-accent hover:text-foreground">
                            <ExternalLink className="size-3.5" />
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Pagination */}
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
