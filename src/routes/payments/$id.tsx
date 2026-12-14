import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Wallet } from "lucide-react";
import { toast } from "sonner";
import { getSettlement, recordPayment, disputeSettlement, cancelSettlement } from "@/lib/payments.functions";
import { AppShell } from "@/components/ops/AppShell";
import { Page, PageHeader, SectionTitle, EmptyState, ErrorState, TableSkeleton } from "@/components/ops/Page";
import { PaymentBadge, StatusBadge } from "@/components/ops/StatusBadge";
import { formatPkr, formatDate } from "@/lib/format";
import { useMe } from "@/lib/use-me";
import type { ParcelStatus, PaymentStatus } from "@/lib/status";

export const Route = createFileRoute("/payments/$id")({
  head: () => ({
    meta: [
      { title: "Settlement — Parcelo" },
      { name: "description", content: "Courier settlement breakdown, payments received and parcels included." },
      { property: "og:title", content: "Settlement — Parcelo" },
      { property: "og:description", content: "Courier settlement breakdown, payments received and parcels included." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SettlementPage,
});

const today = () => new Date().toISOString().slice(0, 10);

function SettlementPage() {
  const { id } = Route.useParams();
  const { data: me } = useMe();
  const q = useQuery({ queryKey: ["settlement", id], queryFn: () => getSettlement({ data: { id } }) });

  return (
    <AppShell>
      <Page>
        <Link to="/payments" className="mb-3 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-3.5" /> Courier payments
        </Link>
        {q.isLoading ? (
          <TableSkeleton rows={6} />
        ) : q.isError ? (
          <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />
        ) : !q.data ? (
          <EmptyState icon={Wallet} title="Settlement not found" description="It may have been removed." />
        ) : (
          <Detail data={q.data} canFinance={!!me?.canFinance} />
        )}
      </Page>
    </AppShell>
  );
}

type Data = NonNullable<Awaited<ReturnType<typeof getSettlement>>>;

function Detail({ data, canFinance }: { data: Data; canFinance: boolean }) {
  const s = data.settlement;
  const net = Number(s.net_amount);
  const received = Number(s.amount_received);
  const balance = net - received;
  return (
    <>
      <PageHeader
        eyebrow={s.couriers?.name ?? "Settlement"}
        title={<span className="font-mono">{s.settlement_no}</span>}
        description={`Parcels up to ${formatDate(s.period_to)} · created ${formatDate(s.created_at)}`}
        actions={<PaymentBadge status={s.status as PaymentStatus} />}
      />

      <div className="mb-6 grid gap-4 lg:grid-cols-3">
        <div className="data-panel p-4 lg:col-span-1">
          <SectionTitle>Calculation</SectionTitle>
          <dl className="space-y-1.5 text-sm">
            <Row k="COD collected" v={formatPkr(Number(s.cod_collected))} />
            <Row k="Delivery fees" v={`−${formatPkr(Number(s.delivery_fees))}`} />
            <Row k="Return fees" v={`−${formatPkr(Number(s.return_fees))}`} />
            <Row k="Missing-return deductions" v={`+${formatPkr(Number(s.deductions))}`} />
            <Row k="Adjustment" v={formatPkr(Number(s.adjustment))} />
            <div className="border-t pt-1.5"><Row k="Courier owes" v={formatPkr(net)} bold /></div>
            <Row k="Received" v={formatPkr(received)} />
            <Row k="Balance" v={formatPkr(balance)} bold />
          </dl>
          {s.notes && <p className="mt-3 whitespace-pre-line text-xs text-muted-foreground">{s.notes}</p>}
        </div>

        <div className="data-panel p-4 lg:col-span-2">
          <SectionTitle>Payments received</SectionTitle>
          {data.payments.length === 0 ? (
            <p className="text-sm text-muted-foreground">No payments recorded yet.</p>
          ) : (
            <ul className="divide-y text-sm">
              {data.payments.map((p) => (
                <li key={p.id} className="flex items-center justify-between py-2">
                  <div>
                    <div className="num font-medium">{formatPkr(Number(p.amount))}</div>
                    <div className="text-xs text-muted-foreground">
                      {formatDate(p.paid_on)} · {p.method ?? "—"} {p.reference ? `· ${p.reference}` : ""}
                    </div>
                  </div>
                  <div className="text-xs text-muted-foreground">{p.created_by_name ?? ""}</div>
                </li>
              ))}
            </ul>
          )}
          {canFinance && s.status !== "paid" && <Actions id={s.id} balance={balance} />}
        </div>
      </div>

      <SectionTitle>Parcels in this settlement ({data.parcels.length})</SectionTitle>
      <div className="data-panel overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground">
            <tr>
              <th className="px-3 py-2.5 text-left">Parcel</th>
              <th className="px-3 py-2.5 text-left">Customer</th>
              <th className="px-3 py-2.5 text-left">Status</th>
              <th className="px-3 py-2.5 text-right">COD</th>
              <th className="px-3 py-2.5 text-right">Charges</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {data.parcels.map((p) => (
              <tr key={p.id} className="hover:bg-muted/30">
                <td className="px-3 py-2">
                  <Link to="/parcels/$id" params={{ id: p.id }} className="font-mono text-xs font-medium hover:underline">{p.parcel_no}</Link>
                </td>
                <td className="px-3 py-2">{p.orders?.customer_name} <span className="text-xs text-muted-foreground">{p.orders?.city}</span></td>
                <td className="px-3 py-2"><StatusBadge status={p.status as ParcelStatus} /></td>
                <td className="px-3 py-2 text-right num">{formatPkr(Number(p.cod_amount))}</td>
                <td className="px-3 py-2 text-right num">{formatPkr(Number(p.courier_charges))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Row({ k, v, bold }: { k: string; v: string; bold?: boolean }) {
  return (
    <div className={`flex justify-between ${bold ? "font-semibold" : ""}`}>
      <dt className="text-muted-foreground">{k}</dt>
      <dd className="num">{v}</dd>
    </div>
  );
}

function Actions({ id, balance }: { id: string; balance: number }) {
  const qc = useQueryClient();
  const [amount, setAmount] = useState(String(Math.max(0, Math.round(balance * 100) / 100)));
  const [date, setDate] = useState(today());
  const [method, setMethod] = useState("Bank transfer");
  const [reference, setReference] = useState("");
  const done = () => {
    qc.invalidateQueries({ queryKey: ["settlement", id] });
    qc.invalidateQueries({ queryKey: ["settlements"] });
    qc.invalidateQueries({ queryKey: ["payables"] });
  };
  const pay = useMutation({
    mutationFn: () =>
      recordPayment({ data: { id, amount: Number(amount), date, method, reference: reference || undefined } }),
    onSuccess: () => { toast.success("Payment recorded"); setReference(""); done(); },
    onError: (e: Error) => toast.error(e.message),
  });
  const navigate = useNavigate();
  const cancel = useMutation({
    mutationFn: () => cancelSettlement({ data: { id } }),
    onSuccess: () => { toast.success("Settlement cancelled"); done(); navigate({ to: "/payments" }); },
    onError: (e: Error) => toast.error(e.message),
  });
  const dispute = useMutation({
    mutationFn: (note: string) => disputeSettlement({ data: { id, note } }),
    onSuccess: () => { toast.success("Marked as disputed"); done(); },
    onError: (e: Error) => toast.error(e.message),
  });
  const input = "mt-1 w-full rounded-md border bg-background px-2.5 py-1.5 text-sm";
  return (
    <form
      onSubmit={(e) => { e.preventDefault(); pay.mutate(); }}
      className="mt-4 grid gap-3 border-t pt-4 sm:grid-cols-4"
    >
      <label className="text-xs font-medium">Amount
        <input type="number" step="0.01" min="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} className={`${input} num`} />
      </label>
      <label className="text-xs font-medium">Date
        <input type="date" required value={date} onChange={(e) => setDate(e.target.value)} className={input} />
      </label>
      <label className="text-xs font-medium">Method
        <select value={method} onChange={(e) => setMethod(e.target.value)} className={input}>
          <option>Bank transfer</option><option>Cheque</option><option>Cash</option><option>Offset</option>
        </select>
      </label>
      <label className="text-xs font-medium">Reference
        <input value={reference} maxLength={100} onChange={(e) => setReference(e.target.value)} className={input} />
      </label>
      <div className="flex gap-2 sm:col-span-4">
        <button disabled={pay.isPending} className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground disabled:opacity-50">
          {pay.isPending ? "Saving…" : "Record payment"}
        </button>
        <button
          type="button"
          disabled={dispute.isPending}
          onClick={() => {
            const note = prompt("What is disputed?");
            if (note && note.trim().length >= 3) dispute.mutate(note.trim());
          }}
          className="rounded-md border border-danger/30 px-3 py-1.5 text-sm text-danger hover:bg-danger/5"
        >
          Mark disputed
        </button>
        <button
          type="button"
          disabled={cancel.isPending}
          onClick={() => confirm("Cancel this settlement and release its parcels? Only works when no payment is recorded.") && cancel.mutate()}
          className="rounded-md border px-3 py-1.5 text-sm text-muted-foreground hover:bg-accent"
        >
          Cancel settlement
        </button>
      </div>
    </form>
  );
}
