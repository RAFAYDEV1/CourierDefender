import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { motion } from "motion/react";
import {
  Package,
  Truck,
  CheckCircle2,
  AlertTriangle,
  Coins,
  Receipt,
  ArrowUpRight,
  Plus,
  Building2,
  Clock,
  ShieldAlert,
} from "lucide-react";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";
import { getDashboard } from "@/lib/ops.functions";
import { AppShell } from "@/components/ops/AppShell";
import { Page, PageHeader, SectionTitle, ErrorState, TableSkeleton } from "@/components/ops/Page";
import { formatPkr, formatNumber, formatDate } from "@/lib/format";
import { useMe } from "@/lib/use-me";

export const Route = createFileRoute("/dashboard")({
  head: () => ({
    meta: [
      { title: "Dashboard — Parcelo" },
      { name: "description", content: "Live overview of parcels, deliveries, returns and COD." },
      { property: "og:title", content: "Dashboard — Parcelo" },
      { property: "og:description", content: "Live overview of parcels, deliveries, returns and COD." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: DashboardPage,
});

function DashboardPage() {
  const { data: me } = useMe();
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["dashboard"],
    queryFn: () => getDashboard(),
    refetchInterval: 30_000,
  });

  return (
    <AppShell>
      <Page>
        <PageHeader
          eyebrow="Real-Time Operations"
          title="Operations Dashboard"
          description="Carrier performance telemetry, in-flight parcel tracking, and COD reconciliation"
          actions={
            <div className="flex items-center gap-2">
              <Link
                to="/parcels"
                className="inline-flex items-center gap-1.5 rounded-md border bg-surface px-3 py-1.5 text-xs font-medium text-foreground hover:bg-accent transition-colors"
              >
                <Package className="size-3.5" />
                <span>Track Parcels</span>
              </Link>
              {me?.canWrite && (
                <Link
                  to="/dispatches/new"
                  className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90 transition-colors shadow-xs"
                >
                  <Plus className="size-3.5" />
                  <span>Create Dispatch</span>
                </Link>
              )}
            </div>
          }
        />

        {isLoading && <TableSkeleton rows={6} cols={4} />}

        {isError && (
          <ErrorState
            message={
              error instanceof Error ? error.message : "Failed to load operations dashboard."
            }
            onRetry={() => refetch()}
          />
        )}

        {data && (
          <div className="space-y-6">
            {/* Urgent Alerts Banner */}
            {(data.summary.overdue > 0 || data.summary.returns_missing > 0) && (
              <div className="space-y-2">
                {data.summary.overdue > 0 && (
                  <div className="flex items-center justify-between rounded-lg border border-warning/30 bg-warning-soft px-4 py-3 text-xs text-warning">
                    <div className="flex items-center gap-2.5">
                      <Clock className="size-4 shrink-0 text-warning" />
                      <div>
                        <span className="font-semibold">Overdue Shipments:</span>{" "}
                        <span className="num font-bold">{data.summary.overdue}</span> in-flight
                        parcels have exceeded their estimated delivery window.
                      </div>
                    </div>
                    <Link
                      to="/parcels"
                      search={{ q: "" } as any}
                      className="shrink-0 font-medium underline underline-offset-2 hover:opacity-80 ml-2"
                    >
                      Inspect Overdue
                    </Link>
                  </div>
                )}
                {data.summary.returns_missing > 0 && (
                  <div className="flex items-center justify-between rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-xs text-danger">
                    <div className="flex items-center gap-2.5">
                      <ShieldAlert className="size-4 shrink-0 text-danger" />
                      <div>
                        <span className="font-semibold">Missing Returns Alert:</span>{" "}
                        <span className="num font-bold">{data.summary.returns_missing}</span>{" "}
                        returned shipments are unaccounted for at the destination hub.
                      </div>
                    </div>
                    <Link
                      to="/parcels"
                      className="shrink-0 font-medium underline underline-offset-2 hover:opacity-80 ml-2"
                    >
                      Review Claims
                    </Link>
                  </div>
                )}
              </div>
            )}

            {/* KPI Stat Cards Grid */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              {/* Card 1: Total Parcels */}
              <div className="rounded-lg border bg-surface p-3.5 shadow-panel">
                <div className="flex items-center justify-between text-muted-foreground">
                  <span className="text-xs font-medium">Total Parcels</span>
                  <Package className="size-3.5" />
                </div>
                <div className="mt-2 num text-2xl font-bold tracking-tight text-foreground">
                  {formatNumber(data.summary.total_parcels)}
                </div>
                <div className="mt-1 text-[11px] text-muted-foreground truncate">
                  <span className="num font-medium text-foreground">{data.summary.pending}</span>{" "}
                  pending dispatch
                </div>
              </div>

              {/* Card 2: In Flight */}
              <div className="rounded-lg border bg-surface p-3.5 shadow-panel">
                <div className="flex items-center justify-between text-info">
                  <span className="text-xs font-medium">In-Flight</span>
                  <Truck className="size-3.5" />
                </div>
                <div className="mt-2 num text-2xl font-bold tracking-tight text-info">
                  {formatNumber(data.summary.in_flight)}
                </div>
                <div className="mt-1 text-[11px] text-muted-foreground truncate">
                  <span className="num font-medium text-foreground">{data.summary.in_transit}</span>{" "}
                  in transit
                </div>
              </div>

              {/* Card 3: Delivered */}
              <div className="rounded-lg border bg-surface p-3.5 shadow-panel">
                <div className="flex items-center justify-between text-success">
                  <span className="text-xs font-medium">Delivered</span>
                  <CheckCircle2 className="size-3.5" />
                </div>
                <div className="mt-2 num text-2xl font-bold tracking-tight text-success">
                  {formatNumber(data.summary.delivered)}
                </div>
                <div className="mt-1 text-[11px] text-muted-foreground truncate">
                  {data.summary.dispatched > 0 ? (
                    <span className="num font-medium text-success">
                      {Math.round((data.summary.delivered / data.summary.dispatched) * 100)}%
                    </span>
                  ) : (
                    "0%"
                  )}{" "}
                  success rate
                </div>
              </div>

              {/* Card 4: Exceptions */}
              <div className="rounded-lg border bg-surface p-3.5 shadow-panel">
                <div className="flex items-center justify-between text-danger">
                  <span className="text-xs font-medium">Returns & Failed</span>
                  <AlertTriangle className="size-3.5" />
                </div>
                <div className="mt-2 num text-2xl font-bold tracking-tight text-danger">
                  {formatNumber(data.summary.returned_reported + data.summary.failed)}
                </div>
                <div className="mt-1 text-[11px] text-muted-foreground truncate">
                  <span className="num">{data.summary.failed}</span> failed ·{" "}
                  <span className="num">{data.summary.returns_pending}</span> pending return
                </div>
              </div>

              {/* Card 5: COD Delivered */}
              <div className="rounded-lg border bg-surface p-3.5 shadow-panel">
                <div className="flex items-center justify-between text-muted-foreground">
                  <span className="text-xs font-medium">COD Collected</span>
                  <Coins className="size-3.5 text-success" />
                </div>
                <div className="mt-2 num text-lg font-bold tracking-tight text-foreground truncate">
                  {formatPkr(data.summary.cod_delivered, { compact: true })}
                </div>
                <div className="mt-1 text-[11px] text-muted-foreground truncate">
                  <span className="num">
                    {formatPkr(data.summary.cod_in_flight, { compact: true })}
                  </span>{" "}
                  in-flight
                </div>
              </div>

              {/* Card 6: Courier Charges Outstanding */}
              <div className="rounded-lg border bg-surface p-3.5 shadow-panel">
                <div className="flex items-center justify-between text-muted-foreground">
                  <span className="text-xs font-medium">Outstanding Fees</span>
                  <Receipt className="size-3.5 text-warning" />
                </div>
                <div className="mt-2 num text-lg font-bold tracking-tight text-warning truncate">
                  {formatPkr(data.summary.courier_charges_outstanding, { compact: true })}
                </div>
                <div className="mt-1 text-[11px] text-muted-foreground truncate">
                  Total: {formatPkr(data.summary.courier_charges_total, { compact: true })}
                </div>
              </div>
            </div>

            {/* Trends Chart */}
            <div className="rounded-lg border bg-surface p-5 shadow-panel">
              <div className="mb-4 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-foreground">
                    21-Day Parcel Volume Trends
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Daily volume comparison of dispatched, delivered, and returned shipments
                  </p>
                </div>
                <div className="flex items-center gap-3 text-xs text-muted-foreground">
                  <span className="flex items-center gap-1.5">
                    <span className="size-2.5 rounded-full bg-info" /> Dispatched
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="size-2.5 rounded-full bg-success" /> Delivered
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="size-2.5 rounded-full bg-warning" /> Returned
                  </span>
                </div>
              </div>

              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={data.trends}
                    margin={{ top: 10, right: 10, left: -20, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id="colorDispatched" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="var(--color-info)" stopOpacity={0.25} />
                        <stop offset="95%" stopColor="var(--color-info)" stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id="colorDelivered" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="var(--color-success)" stopOpacity={0.25} />
                        <stop offset="95%" stopColor="var(--color-success)" stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id="colorReturned" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="var(--color-warning)" stopOpacity={0.25} />
                        <stop offset="95%" stopColor="var(--color-warning)" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      vertical={false}
                      stroke="var(--color-border)"
                    />
                    <XAxis
                      dataKey="day"
                      tickFormatter={(d) => {
                        const date = new Date(d);
                        return `${date.getDate()} ${date.toLocaleString("default", { month: "short" })}`;
                      }}
                      tick={{ fontSize: 11, fill: "var(--color-muted-foreground)" }}
                      stroke="var(--color-border)"
                    />
                    <YAxis
                      tick={{ fontSize: 11, fill: "var(--color-muted-foreground)" }}
                      stroke="var(--color-border)"
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "var(--color-popover)",
                        borderColor: "var(--color-border)",
                        borderRadius: "var(--radius-md)",
                        fontSize: "12px",
                      }}
                      labelFormatter={(label) => formatDate(String(label))}
                    />
                    <Area
                      type="monotone"
                      dataKey="dispatched"
                      name="Dispatched"
                      stroke="var(--color-info)"
                      fillOpacity={1}
                      fill="url(#colorDispatched)"
                      strokeWidth={2}
                    />
                    <Area
                      type="monotone"
                      dataKey="delivered"
                      name="Delivered"
                      stroke="var(--color-success)"
                      fillOpacity={1}
                      fill="url(#colorDelivered)"
                      strokeWidth={2}
                    />
                    <Area
                      type="monotone"
                      dataKey="returned"
                      name="Returned"
                      stroke="var(--color-warning)"
                      fillOpacity={1}
                      fill="url(#colorReturned)"
                      strokeWidth={1.5}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Courier Scorecard Table */}
            <div>
              <SectionTitle
                aside={
                  <Link
                    to="/couriers"
                    className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                  >
                    <span>Manage all couriers</span>
                    <ArrowUpRight className="size-3.5" />
                  </Link>
                }
              >
                Carrier Performance Scorecard
              </SectionTitle>

              <div className="data-panel">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b bg-muted/40 font-semibold text-muted-foreground">
                      <tr>
                        <th className="py-2.5 pl-4 pr-3">Courier</th>
                        <th className="px-3 py-2.5 text-right">Total Parcels</th>
                        <th className="px-3 py-2.5 text-right">Delivered</th>
                        <th className="px-3 py-2.5 text-right">Success Rate</th>
                        <th className="px-3 py-2.5 text-right">In-Flight</th>
                        <th className="px-3 py-2.5 text-right">Failed</th>
                        <th className="px-3 py-2.5 text-right">Returns</th>
                        <th className="px-3 py-2.5 text-right">Avg Days</th>
                        <th className="px-3 py-2.5 text-right">Total Charges</th>
                        <th className="px-3 py-2.5 text-right">Outstanding</th>
                        <th className="py-2.5 pl-3 pr-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {data.couriers.map((c) => {
                        const successRate =
                          c.total > 0 ? Math.round((c.delivered / c.total) * 100) : 0;
                        return (
                          <tr key={c.courier_id} className="hover:bg-accent/40 transition-colors">
                            <td className="py-3 pl-4 pr-3">
                              <div className="flex items-center gap-2">
                                <span className="font-mono text-[11px] font-bold rounded bg-muted px-1.5 py-0.5 border">
                                  {c.code}
                                </span>
                                <div>
                                  <div className="font-semibold text-foreground">{c.name}</div>
                                  {c.status === "inactive" && (
                                    <span className="text-[10px] text-muted-foreground font-normal">
                                      Inactive
                                    </span>
                                  )}
                                </div>
                              </div>
                            </td>
                            <td className="num px-3 py-3 text-right font-medium text-foreground">
                              {formatNumber(c.total)}
                            </td>
                            <td className="num px-3 py-3 text-right text-success font-medium">
                              {formatNumber(c.delivered)}
                            </td>
                            <td className="num px-3 py-3 text-right">
                              <span
                                className={`inline-block rounded px-1.5 py-0.5 font-bold ${
                                  successRate >= 80
                                    ? "bg-success-soft text-success"
                                    : successRate >= 60
                                      ? "bg-warning-soft text-warning"
                                      : "bg-muted text-muted-foreground"
                                }`}
                              >
                                {successRate}%
                              </span>
                            </td>
                            <td className="num px-3 py-3 text-right text-info font-medium">
                              {formatNumber(c.in_flight)}
                            </td>
                            <td className="num px-3 py-3 text-right text-danger">
                              {formatNumber(c.failed)}
                            </td>
                            <td className="num px-3 py-3 text-right text-warning">
                              {formatNumber(c.returned)}
                              {c.returns_missing > 0 && (
                                <span className="ml-1 text-[10px] text-danger font-bold">
                                  ({c.returns_missing} lost)
                                </span>
                              )}
                            </td>
                            <td className="num px-3 py-3 text-right text-muted-foreground">
                              {c.avg_delivery_days ? `${c.avg_delivery_days}d` : "—"}
                            </td>
                            <td className="num px-3 py-3 text-right text-muted-foreground">
                              {formatPkr(c.charges, { compact: true })}
                            </td>
                            <td className="num px-3 py-3 text-right font-medium text-warning">
                              {formatPkr(c.outstanding, { compact: true })}
                            </td>
                            <td className="py-3 pl-3 pr-4 text-right">
                              <Link
                                to="/parcels"
                                search={{ courier: c.courier_id } as any}
                                className="inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium hover:bg-accent"
                              >
                                Parcels
                              </Link>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        )}
      </Page>
    </AppShell>
  );
}
