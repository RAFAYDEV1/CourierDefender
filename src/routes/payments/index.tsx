import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Wallet, Plus, X } from "lucide-react";
import { toast } from "sonner";
import {
  getPayables,
  listSettlements,
  createSettlement,
  setReturnFee,
  type PayableRow,
} from "@/lib/payments.functions";
import { AppShell } from "@/components/ops/AppShell";
import { Page, PageHeader, SectionTitle, EmptyState, ErrorState, TableSkeleton } from "@/components/ops/Page";
import { PaymentBadge } from "@/components/ops/StatusBadge";
import { formatPkr, formatNumber, formatDate } from "@/lib/format";
import { useMe } from "@/lib/use-me";
import type { PaymentStatus } from "@/lib/status";

export const Route = createFileRoute("/payments/")({
  head: () => ({
    meta: [
      { title: "Courier payments — Parcelo" },
      { name: "description", content: "Calculate courier fees and deductions, create settlements and reconcile payments." },
      { property: "og:title", content: "Courier payments — Parcelo" },
      { property: "og:description", content: "Calculate courier fees and deductions, create settlements and reconcile payments." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PaymentsPage,
});

const today = () => new Date().toISOString().slice(0, 10);

function PaymentsPage() {
  const { data: me } = useMe();
  const payables = useQuery({ queryKey: ["payables"], queryFn: () => getPayables(), enabled: !!me?.canFinance });
  const settlements = useQuery({ queryKey: ["settlements"], queryFn: () => listSettlements({ data: {} }), enabled: !!me?.canFinance });
  const [creating, setCreating] = useState<PayableRow | null>(null);

  const rows = payables.data ?? [];
  const totals = rows.reduce(
    (a, r) => ({
      cod: a.cod + r.cod_collected,
      fees: a.fees + r.delivery_fees + r.return_fees,
      ded: a.ded + r.deductions,
      net: a.net + r.net_payable,
      os: a.os + r.settled_outstanding,
    }),
    { cod: 0, fees: 0, ded: 0, net: 0, os: 0 },
  );

  if (me && !me.canFinance) {
    return (
      <AppShell>
        <Page>
          <p className="text-sm text-muted-foreground">Courier payments are visible to finance roles only.</p>
        </Page>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <Page>
        <PageHeader
          eyebrow="Finance"
          title="Courier payments"
          description="What each courier owes you: COD collected minus delivery and return fees, plus deductions for missing returns."
        />

        <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Kpi label="COD collected (unsettled)" value={totals.cod} />
          <Kpi label="Courier fees" value={-totals.fees} />
          <Kpi label="Deductions" value={totals.ded} />
          <Kpi label="Net to settle" value={totals.net} strong />
          <Kpi label="Settled, awaiting payment" value={totals.os} />
        </div>

        <SectionTitle>Reconciliation by courier</SectionTitle>
        <div className="data-panel mb-8 overflow-hidden">
          {payables.isLoading ? (
            <TableSkeleton cols={8} rows={5} />
          ) : payables.isError ? (
            <ErrorState message={(payables.error as Error).message} onRetry={() => payables.refetch()} />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2.5 text-left">Courier</th>
                    <th className="px-3 py-2.5 text-right">Delivered</th>
                    <th className="px-3 py-2.5 text-right">COD</th>
                    <th className="px-3 py-2.5 text-right">Delivery fees</th>
                    <th className="px-3 py-2.5 text-right">Return fees</th>
                    <th className="px-3 py-2.5 text-right">Deductions</th>
                    <th className="px-3 py-2.5 text-right">Net to settle</th>
                    <th className="px-3 py-2.5 text-right">Awaiting</th>
                    <th className="px-3 py-2.5" />
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {rows.map((r) => (
                    <tr key={r.courier_id} className="hover:bg-muted/30">
                      <td className="px-3 py-2.5">
                        <div className="font-medium">{r.name}</div>
                        <ReturnFee row={r} editable={!!me?.canWrite} />
                      </td>
                      <td className="px-3 py-2.5 text-right num">{formatNumber(r.delivered_count)}</td>
                      <td className="px-3 py-2.5 text-right num">{formatPkr(r.cod_collected)}</td>
                      <td className="px-3 py-2.5 text-right num text-muted-foreground">−{formatPkr(r.delivery_fees)}</td>
                      <td className="px-3 py-2.5 text-right num text-muted-foreground">
                        −{formatPkr(r.return_fees)}
                        <div className="text-[11px]">{formatNumber(r.return_count)} returns</div>
                      </td>
                      <td className="px-3 py-2.5 text-right num">
                        {r.deductions ? `+${formatPkr(r.deductions)}` : "—"}
                        {r.missing_count > 0 && (
                          <div className="text-[11px] text-danger">{r.missing_count} missing</div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right num font-semibold">{formatPkr(r.net_payable)}</td>
                      <td className="px-3 py-2.5 text-right num">
                        {r.settled_outstanding ? formatPkr(r.settled_outstanding) : "—"}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        {me?.canFinance && r.delivered_count + r.return_count + r.missing_count > 0 && (
                          <button
                            onClick={() => setCreating(r)}
                            className="inline-flex items-center gap-1 rounded-md bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground hover:bg-primary/90"
                          >
                            <Plus className="size-3.5" aria-hidden /> Settle
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <SectionTitle>Settlements</SectionTitle>
        <div className="data-panel overflow-hidden">
          {settlements.isLoading ? (
            <TableSkeleton cols={6} rows={4} />
          ) : settlements.isError ? (
            <ErrorState message={(settlements.error as Error).message} onRetry={() => settlements.refetch()} />
          ) : !settlements.data?.length ? (
            <EmptyState
              icon={Wallet}
              title="No settlements yet"
              description="Use “Settle” on a courier above to lock in their balance and start tracking payment."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2.5 text-left">Settlement</th>
                    <th className="px-3 py-2.5 text-left">Courier</th>
                    <th className="px-3 py-2.5 text-left">Up to</th>
                    <th className="px-3 py-2.5 text-right">Parcels</th>
                    <th className="px-3 py-2.5 text-right">Net</th>
                    <th className="px-3 py-2.5 text-right">Received</th>
                    <th className="px-3 py-2.5 text-left">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {settlements.data.map((s) => (
                    <tr key={s.id} className="hover:bg-muted/30">
                      <td className="px-3 py-2.5">
                        <Link to="/payments/$id" params={{ id: s.id }} className="font-mono text-xs font-medium hover:underline">
                          {s.settlement_no}
                        </Link>
                      </td>
                      <td className="px-3 py-2.5">{s.couriers?.name}</td>
                      <td className="px-3 py-2.5 num text-xs">{formatDate(s.period_to)}</td>
                      <td className="px-3 py-2.5 text-right num">{formatNumber(s.parcel_count)}</td>
                      <td className="px-3 py-2.5 text-right num font-medium">{formatPkr(Number(s.net_amount))}</td>
                      <td className="px-3 py-2.5 text-right num">{formatPkr(Number(s.amount_received))}</td>
                      <td className="px-3 py-2.5"><PaymentBadge status={s.status as PaymentStatus} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {creating && <CreateDialog row={creating} onClose={() => setCreating(null)} />}
      </Page>
    </AppShell>
  );
}

function Kpi({ label, value, strong }: { label: string; value: number; strong?: boolean }) {
  return (
    <div className="data-panel p-4">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={`num mt-2 text-xl ${strong ? "font-semibold" : "font-medium"}`}>{formatPkr(value)}</div>
    </div>
  );
}

function ReturnFee({ row, editable }: { row: PayableRow; editable: boolean }) {
  const qc = useQueryClient();
  const [edit, setEdit] = useState(false);
  const [v, setV] = useState(String(row.return_fee));
  const m = useMutation({
    mutationFn: () => setReturnFee({ data: { id: row.courier_id, fee: Number(v) || 0 } }),
    onSuccess: () => {
      toast.success("Return fee updated");
      setEdit(false);
      qc.invalidateQueries({ queryKey: ["payables"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  if (edit)
    return (
      <form
        onSubmit={(e) => { e.preventDefault(); m.mutate(); }}
        className="mt-1 flex items-center gap-1"
      >
        <input
          autoFocus
          type="number"
          min={0}
          value={v}
          onChange={(e) => setV(e.target.value)}
          aria-label="Return fee per parcel"
          className="w-20 rounded border bg-background px-1.5 py-0.5 text-xs num"
        />
        <button className="text-xs font-medium text-primary" disabled={m.isPending}>Save</button>
        <button type="button" onClick={() => setEdit(false)} className="text-xs text-muted-foreground">Cancel</button>
      </form>
    );
  return (
    <div className="text-[11px] text-muted-foreground">
      Return fee {formatPkr(row.return_fee)} / parcel
      {editable && (
        <button onClick={() => setEdit(true)} className="ml-1.5 underline hover:text-foreground">edit</button>
      )}
    </div>
  );
}

function CreateDialog({ row, onClose }: { row: PayableRow; onClose: () => void }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [to, setTo] = useState(today());
  const [adj, setAdj] = useState("0");
  const [notes, setNotes] = useState("");
  const m = useMutation({
    mutationFn: () =>
      createSettlement({ data: { courier: row.courier_id, to, adjustment: Number(adj) || 0, notes: notes || undefined } }),
    onSuccess: ({ id }) => {
      toast.success("Settlement created");
      qc.invalidateQueries({ queryKey: ["payables"] });
      qc.invalidateQueries({ queryKey: ["settlements"] });
      navigate({ to: "/payments/$id", params: { id } });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/30 p-4" role="dialog" aria-modal aria-label="Create settlement">
      <form
        onSubmit={(e) => { e.preventDefault(); m.mutate(); }}
        className="w-full max-w-md rounded-lg border bg-background p-5 shadow-lg"
      >
        <div className="mb-4 flex items-start justify-between">
          <div>
            <div className="text-base font-semibold">Settle {row.name}</div>
            <div className="text-xs text-muted-foreground">Locks all unsettled delivered and returned parcels up to the date.</div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close"><X className="size-4" /></button>
        </div>
        <dl className="mb-4 space-y-1 rounded-md bg-muted/40 p-3 text-sm">
          <Line k="COD collected" v={formatPkr(row.cod_collected)} />
          <Line k="Delivery fees" v={`−${formatPkr(row.delivery_fees)}`} />
          <Line k="Return fees" v={`−${formatPkr(row.return_fees)}`} />
          <Line k="Missing-return deductions" v={`+${formatPkr(row.deductions)}`} />
          <Line k="Adjustment" v={formatPkr(Number(adj) || 0)} />
          <div className="border-t pt-1">
            <Line k="Courier owes (all to date)" v={formatPkr(row.net_payable + (Number(adj) || 0))} bold />
          </div>
        </dl>
        <label className="mb-3 block text-xs font-medium">
          Include parcels up to
          <input type="date" required value={to} max={today()} onChange={(e) => setTo(e.target.value)} className="mt-1 w-full rounded-md border bg-background px-2.5 py-1.5 text-sm" />
        </label>
        <label className="mb-3 block text-xs font-medium">
          Extra adjustment (PKR, use minus for a credit to the courier)
          <input type="number" value={adj} onChange={(e) => setAdj(e.target.value)} className="mt-1 w-full rounded-md border bg-background px-2.5 py-1.5 text-sm num" />
        </label>
        <label className="mb-4 block text-xs font-medium">
          Notes
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} rows={2} className="mt-1 w-full rounded-md border bg-background px-2.5 py-1.5 text-sm" />
        </label>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-md border px-3 py-1.5 text-sm">Cancel</button>
          <button disabled={m.isPending} className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground disabled:opacity-50">
            {m.isPending ? "Creating…" : "Create settlement"}
          </button>
        </div>
      </form>
    </div>
  );
}

function Line({ k, v, bold }: { k: string; v: string; bold?: boolean }) {
  return (
    <div className={`flex justify-between ${bold ? "font-semibold" : ""}`}>
      <dt className="text-muted-foreground">{k}</dt>
      <dd className="num">{v}</dd>
    </div>
  );
}
