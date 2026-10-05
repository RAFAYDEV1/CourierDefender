import { useState, useMemo } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Undo2,
  Search,
  Filter,
  X,
  CheckCircle2,
  Clock,
  Building2,
  ExternalLink,
  CheckCheck,
} from "lucide-react";
import {
  listReturns,
  listCouriers,
  settleReturn,
  getReconciliationSummary,
  type ReturnFilters,
  type ReturnCondition,
} from "@/lib/ops.functions";
import { AppShell } from "@/components/ops/AppShell";
import {
  Page,
  PageHeader,
  EmptyState,
  ErrorState,
  TableSkeleton,
  Pager,
} from "@/components/ops/Page";
import { formatPkr, formatDate } from "@/lib/format";
import { useDebounced, useMe } from "@/lib/use-me";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/returns/")({
  component: ReturnsPage,
});

type SettledFilter = "all" | "unsettled" | "settled";

const CONDITION_META: Record<ReturnCondition, { label: string; color: string }> = {
  resaleable:    { label: "Resaleable",    color: "bg-success-soft text-success border-success/25" },
  damaged:       { label: "Damaged",       color: "bg-danger-soft text-danger border-danger/25" },
  missing_items: { label: "Missing items", color: "bg-warning-soft text-warning border-warning/30" },
  refused:       { label: "Refused",       color: "bg-info-soft text-info border-info/25" },
  unknown:       { label: "Unknown",       color: "bg-neutral-soft text-muted-foreground border-border" },
};

const ACTION_META: Record<string, { label: string }> = {
  restock: { label: "Restock" },
  discard: { label: "Discard" },
  reship:  { label: "Re-ship" },
  pending: { label: "Pending" },
};

function ConditionBadge({ value }: { value: ReturnCondition }) {
  const m = CONDITION_META[value] ?? CONDITION_META.unknown;
  return (
    <span className={cn("inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-medium", m.color)}>
      {m.label}
    </span>
  );
}

function ReturnsPage() {
  const qc = useQueryClient();
  const { data: me } = useMe();

  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounced(search, 300);
  const [settledFilter, setSettledFilter] = useState<SettledFilter>("all");
  const [selectedCourier, setSelectedCourier] = useState("");
  const [selectedCondition, setSelectedCondition] = useState<ReturnCondition | "">("");
  const [page, setPage] = useState(1);
  const pageSize = 25;

  const filters = useMemo((): ReturnFilters => ({
    q: debouncedSearch || undefined,
    settled:
      settledFilter === "unsettled" ? false
      : settledFilter === "settled" ? true
      : undefined,
    courier: selectedCourier || undefined,
    condition: (selectedCondition as ReturnCondition) || undefined,
    page,
    pageSize,
  }), [debouncedSearch, settledFilter, selectedCourier, selectedCondition, page, pageSize]);

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["returns", filters],
    queryFn: () => listReturns({ data: filters }),
  });

  const { data: couriers } = useQuery({
    queryKey: ["couriers"],
    queryFn: () => listCouriers(),
  });

  const { data: reconciliation, isLoading: reconLoading } = useQuery({
    queryKey: ["reconciliation"],
    queryFn: () => getReconciliationSummary(),
  });

  const settleMutation = useMutation({
    mutationFn: (return_id: string) => settleReturn({ data: { return_id } }),
    onSuccess: () => {
      toast.success("Return marked as settled");
      qc.invalidateQueries({ queryKey: ["returns"] });
      qc.invalidateQueries({ queryKey: ["reconciliation"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const rows = data?.rows ?? [];
  const total = data?.total ?? 0;
  const totalPages = Math.ceil(total / pageSize);

  const clearFilters = () => {
    setSearch(""); setSelectedCourier(""); setSelectedCondition(""); setSettledFilter("all"); setPage(1);
  };
  const hasFilters = search || selectedCourier || selectedCondition || settledFilter !== "all";

  const totalLost      = reconciliation?.reduce((a, r) => a + r.cod_lost,      0) ?? 0;
  const totalUnsettled = reconciliation?.reduce((a, r) => a + r.unsettled,      0) ?? 0;
  const totalExpected  = reconciliation?.reduce((a, r) => a + r.cod_expected,   0) ?? 0;
  const totalRecovered = reconciliation?.reduce((a, r) => a + r.cod_recovered,  0) ?? 0;

  return (
    <AppShell>
      <Page>
        <PageHeader
          eyebrow="Returns & Reconciliation"
          title="Returns"
          description="Track returned parcels, log conditions, and reconcile COD cashflow against courier payouts"
        />

        {/* Summary Cards */}
        <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            { label: "Total COD Expected", value: formatPkr(totalExpected), sub: "from returned parcels", tone: "neutral" },
            { label: "COD Recovered",      value: formatPkr(totalRecovered), sub: "returned by couriers", tone: "success" },
            { label: "COD Lost / Gap",     value: formatPkr(totalLost),      sub: "not yet recovered",    tone: totalLost > 0 ? "danger" : "success" },
            { label: "Unsettled Returns",  value: String(totalUnsettled),    sub: "pending settlement",   tone: totalUnsettled > 0 ? "warning" : "success" },
          ].map((card) => (
            <div key={card.label} className="rounded-xl border bg-surface p-4 shadow-xs">
              <div className="text-[11px] font-medium text-muted-foreground uppercase tracking-wide mb-1">{card.label}</div>
              <div className={cn("text-2xl font-bold tracking-tight",
                card.tone === "danger"  && "text-danger",
                card.tone === "success" && "text-success",
                card.tone === "warning" && "text-warning",
                card.tone === "neutral" && "text-foreground",
              )}>
                {reconLoading ? <span className="inline-block h-6 w-20 rounded bg-muted animate-pulse" /> : card.value}
              </div>
              <div className="text-[11px] text-muted-foreground mt-0.5">{card.sub}</div>
            </div>
          ))}
        </div>

        {/* Per-courier reconciliation table */}
        {reconciliation && reconciliation.length > 0 && (
          <div className="mb-6 rounded-xl border bg-surface shadow-xs overflow-hidden">
            <div className="px-4 py-3 border-b">
              <h3 className="text-sm font-semibold text-foreground">Courier Reconciliation</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b bg-muted/30">
                    {["Courier","Returns","Unsettled","COD Expected","Recovered","Lost / Gap"].map(h => (
                      <th key={h} className="px-4 py-2.5 text-left font-medium text-muted-foreground whitespace-nowrap">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {reconciliation.map((r) => (
                    <tr key={r.courier_id} className="hover:bg-muted/20 transition-colors">
                      <td className="px-4 py-2.5 font-medium text-foreground">
                        <span className="font-mono text-[10px] text-muted-foreground mr-1.5">{r.courier_code}</span>
                        {r.courier_name}
                      </td>
                      <td className="px-4 py-2.5 text-foreground">{r.total_returns}</td>
                      <td className="px-4 py-2.5">
                        {r.unsettled > 0
                          ? <span className="font-semibold text-warning">{r.unsettled}</span>
                          : <span className="text-success">0</span>}
                      </td>
                      <td className="px-4 py-2.5 text-foreground">{formatPkr(r.cod_expected)}</td>
                      <td className="px-4 py-2.5 text-success">{formatPkr(r.cod_recovered)}</td>
                      <td className="px-4 py-2.5">
                        <span className={cn("font-semibold", r.cod_lost > 0 ? "text-danger" : "text-success")}>
                          {r.cod_lost > 0 ? `-${formatPkr(r.cod_lost)}` : "None"}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Filters */}
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <div className="flex rounded-md border bg-surface overflow-hidden text-xs font-medium divide-x">
            {(["all","unsettled","settled"] as SettledFilter[]).map((f) => (
              <button key={f} onClick={() => { setSettledFilter(f); setPage(1); }}
                className={cn("px-3 py-1.5 transition-colors capitalize",
                  settledFilter === f ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground hover:bg-accent")}>
                {f === "all" ? "All returns" : f === "unsettled" ? "Unsettled" : "Settled"}
              </button>
            ))}
          </div>
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground pointer-events-none" />
            <input type="search" placeholder="Search parcel / order / customer…" value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              className="h-8 w-56 rounded-md border bg-surface pl-8 pr-3 text-xs placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
          </div>
          <div className="relative">
            <Building2 className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground pointer-events-none" />
            <select value={selectedCourier} onChange={(e) => { setSelectedCourier(e.target.value); setPage(1); }}
              className="h-8 rounded-md border bg-surface pl-8 pr-8 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring appearance-none cursor-pointer">
              <option value="">All couriers</option>
              {(couriers ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div className="relative">
            <Filter className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground pointer-events-none" />
            <select value={selectedCondition} onChange={(e) => { setSelectedCondition(e.target.value as ReturnCondition | ""); setPage(1); }}
              className="h-8 rounded-md border bg-surface pl-8 pr-8 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring appearance-none cursor-pointer">
              <option value="">All conditions</option>
              {(Object.keys(CONDITION_META) as ReturnCondition[]).map((c) => (
                <option key={c} value={c}>{CONDITION_META[c].label}</option>
              ))}
            </select>
          </div>
          {hasFilters && (
            <button onClick={clearFilters} className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
              <X className="size-3.5" /> Clear
            </button>
          )}
          <span className="ml-auto text-xs text-muted-foreground">
            {isLoading ? "Loading…" : `${total.toLocaleString()} return${total !== 1 ? "s" : ""}`}
          </span>
        </div>

        {isLoading && <TableSkeleton rows={6} cols={7} />}
        {isError && <ErrorState message={error instanceof Error ? error.message : "Failed to load returns."} onRetry={refetch} />}
        {!isLoading && !isError && rows.length === 0 && (
          <EmptyState
            icon={Undo2}
            title="No returns found"
            description={hasFilters ? "Try adjusting your filters." : "Returns will appear here once parcels are recorded as returned."}
          />
        )}

        {!isLoading && rows.length > 0 && (
          <div className="rounded-xl border bg-surface shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b bg-muted/30">
                    {["Parcel","Customer","Courier","Condition","Action","COD Expected","Recovered","Lost","Settled","Recorded",""].map((h, i) => (
                      <th key={i} className="px-4 py-2.5 text-left font-medium text-muted-foreground whitespace-nowrap">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {rows.map((row) => (
                    <tr key={row.id} className="hover:bg-muted/20 transition-colors group">
                      <td className="px-4 py-3 font-mono font-medium text-foreground whitespace-nowrap">
                        <Link to="/parcels/$id" params={{ id: row.parcel_id }} className="hover:text-primary flex items-center gap-1">
                          {row.parcel_no}
                          <ExternalLink className="size-3 opacity-0 group-hover:opacity-60 transition-opacity" />
                        </Link>
                        <div className="text-[10px] text-muted-foreground mt-0.5">{row.order_no}</div>
                      </td>
                      <td className="px-4 py-3 text-foreground">
                        <div className="font-medium">{row.customer_name}</div>
                        {row.city && <div className="text-[10px] text-muted-foreground">{row.city}</div>}
                      </td>
                      <td className="px-4 py-3 text-muted-foreground whitespace-nowrap">
                        <span className="font-mono text-[10px] mr-1">{row.courier_code}</span>{row.courier_name ?? "—"}
                      </td>
                      <td className="px-4 py-3"><ConditionBadge value={row.condition} /></td>
                      <td className="px-4 py-3 text-muted-foreground capitalize">{ACTION_META[row.action_taken]?.label ?? row.action_taken}</td>
                      <td className="px-4 py-3 text-foreground font-medium tabular-nums">{formatPkr(row.cod_amount)}</td>
                      <td className="px-4 py-3 text-success font-medium tabular-nums">{formatPkr(row.cod_recovered)}</td>
                      <td className="px-4 py-3 tabular-nums">
                        <span className={cn("font-semibold", row.cod_lost > 0 ? "text-danger" : "text-success")}>
                          {row.cod_lost > 0 ? `-${formatPkr(row.cod_lost)}` : "None"}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        {row.is_settled
                          ? <span className="inline-flex items-center gap-1 text-success text-[10px] font-medium"><CheckCircle2 className="size-3.5" />Settled</span>
                          : <span className="inline-flex items-center gap-1 text-warning text-[10px] font-medium"><Clock className="size-3.5" />Pending</span>}
                      </td>
                      <td className="px-4 py-3 text-muted-foreground whitespace-nowrap">
                        <div>{formatDate(row.created_at)}</div>
                        {row.recorded_by_name && <div className="text-[10px]">{row.recorded_by_name}</div>}
                      </td>
                      <td className="px-4 py-3">
                        {!row.is_settled && me?.canWrite && (
                          <button onClick={() => settleMutation.mutate(row.id)} disabled={settleMutation.isPending}
                            className="inline-flex items-center gap-1 rounded border border-success/40 px-2 py-1 text-[10px] font-medium text-success hover:bg-success/10 transition-colors disabled:opacity-50">
                            <CheckCheck className="size-3" />Settle
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {total > pageSize && (
              <Pager page={page} pageSize={pageSize} total={total} onPage={setPage} />
            )}
          </div>
        )}
      </Page>
    </AppShell>
  );
}
