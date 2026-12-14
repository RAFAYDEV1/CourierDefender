import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { getCourierReport } from "@/lib/ops.functions";
import { AppShell } from "@/components/ops/AppShell";
import { Page, PageHeader, ErrorState, TableSkeleton } from "@/components/ops/Page";
import { csvCell, formatPkr } from "@/lib/format";

export const Route = createFileRoute("/reports")({
  head: () => ({ meta: [{ title: "Reports — Parcelo" }] }),
  component: ReportsPage,
});

function ReportsPage() {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const q = useQuery({
    queryKey: ["courier-report", from, to],
    queryFn: () => getCourierReport({ data: { ...(from && { from }), ...(to && { to }) } }),
  });
  const download = () => {
    const rows = q.data ?? [];
    const cols = ["code", "name", "total", "delivered", "failed", "returned", "returns_missing", "avg_delivery_days", "charges", "outstanding", "cod_delivered"] as const;
    const csv = [cols.join(","), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(","))].join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `courier-report-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };
  const input = "rounded-md border bg-background px-2.5 py-1.5 text-sm";
  return (
    <AppShell>
      <Page>
        <PageHeader
          eyebrow="Analytics"
          title="Courier performance report"
          description="Delivery results, returns and charges per courier. Leave dates empty for all time."
          actions={
            <button onClick={download} disabled={!q.data?.length} className="inline-flex items-center gap-1.5 rounded-md border bg-surface px-3 py-1.5 text-xs font-medium hover:bg-accent disabled:opacity-50">
              <Download className="size-3.5" /> Export CSV
            </button>
          }
        />
        <div className="mb-4 flex gap-3 text-xs font-medium">
          <label>From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={input} /></label>
          <label>To <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className={input} /></label>
        </div>
        {q.isLoading && <TableSkeleton rows={6} cols={8} />}
        {q.isError && <ErrorState message={(q.error as Error).message} />}
        {q.data && (
          <div className="data-panel overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b bg-muted/40 text-muted-foreground">
                <tr>
                  {["Courier", "Parcels", "Delivered", "Failed", "Returned", "Missing", "Avg days", "Charges", "Outstanding", "COD delivered"].map((h) => (
                    <th key={h} className="px-3 py-2.5">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y">
                {q.data.map((r) => (
                  <tr key={r.code}>
                    <td className="px-3 py-2.5 font-medium">{r.name} <span className="font-mono text-muted-foreground">{r.code}</span></td>
                    <td className="num px-3">{r.total}</td>
                    <td className="num px-3">{r.delivered}</td>
                    <td className="num px-3">{r.failed}</td>
                    <td className="num px-3">{r.returned}</td>
                    <td className="num px-3">{r.returns_missing}</td>
                    <td className="num px-3">{r.avg_delivery_days?.toFixed(1) ?? "—"}</td>
                    <td className="num px-3">{formatPkr(r.charges)}</td>
                    <td className="num px-3">{formatPkr(r.outstanding)}</td>
                    <td className="num px-3">{formatPkr(r.cod_delivered)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Page>
    </AppShell>
  );
}
