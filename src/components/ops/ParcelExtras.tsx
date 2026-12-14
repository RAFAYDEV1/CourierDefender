import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { listComplaints, raiseComplaint, setTracking } from "@/lib/ops.functions";
import { formatDateTime } from "@/lib/format";

const input = "rounded-md border bg-background px-2.5 py-1.5 text-sm";
export const COMPLAINT_LABELS: Record<string, string> = {
  damaged: "Damaged", lost: "Lost", delayed: "Delayed", wrong_item: "Wrong item", payment: "Payment issue", other: "Other",
};

/** Tracking-number editor + complaints for one parcel (detail page). */
export function ParcelExtras({ id, tracking, canWrite }: { id: string; tracking: string | null; canWrite: boolean }) {
  const qc = useQueryClient();
  const [track, setTrack] = useState(tracking ?? "");
  const [category, setCategory] = useState("damaged");
  const [desc, setDesc] = useState("");
  const complaints = useQuery({ queryKey: ["complaints", { parcel: id }], queryFn: () => listComplaints({ data: { parcel: id } }) });
  const saveTrack = useMutation({
    mutationFn: () => setTracking({ data: { id, tracking: track } }),
    onSuccess: () => { toast.success("Tracking number saved"); qc.invalidateQueries({ queryKey: ["parcel", id] }); qc.invalidateQueries({ queryKey: ["parcels"] }); },
    onError: (e: Error) => toast.error(e.message),
  });
  const raise = useMutation({
    mutationFn: () => raiseComplaint({ data: { parcel: id, category: category as "other", description: desc } }),
    onSuccess: () => { toast.success("Complaint raised"); setDesc(""); qc.invalidateQueries({ queryKey: ["complaints"] }); },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {canWrite && (
        <form onSubmit={(e) => { e.preventDefault(); saveTrack.mutate(); }} className="rounded-lg border bg-surface p-4 shadow-panel">
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Tracking number</h3>
          <div className="flex gap-2">
            <input required minLength={3} maxLength={60} value={track} onChange={(e) => setTrack(e.target.value)} className={`${input} flex-1 font-mono`} />
            <button disabled={saveTrack.isPending || track.trim() === (tracking ?? "")} className="rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground disabled:opacity-50">Save</button>
          </div>
        </form>
      )}
      <div className="rounded-lg border bg-surface p-4 shadow-panel">
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Complaints ({complaints.data?.length ?? 0})</h3>
        <ul className="mb-3 space-y-1.5 text-xs">
          {complaints.data?.map((c) => (
            <li key={c.id} className="rounded border p-2">
              <b>{COMPLAINT_LABELS[c.category] ?? c.category}</b> · {c.status} · {formatDateTime(c.created_at)}
              <div className="text-muted-foreground">{c.description}</div>
            </li>
          ))}
        </ul>
        {canWrite && (
          <form onSubmit={(e) => { e.preventDefault(); raise.mutate(); }} className="flex flex-wrap gap-2">
            <select value={category} onChange={(e) => setCategory(e.target.value)} className={input}>
              {Object.entries(COMPLAINT_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
            <input required minLength={3} maxLength={1000} placeholder="Describe the issue" value={desc} onChange={(e) => setDesc(e.target.value)} className={`${input} min-w-0 flex-1`} />
            <button disabled={raise.isPending} className="rounded-md border px-3 py-1.5 text-sm hover:bg-accent disabled:opacity-50">Raise</button>
          </form>
        )}
      </div>
    </div>
  );
}
