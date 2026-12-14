import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";

export type ParcelFormValues = {
  customer_name: string;
  phone: string;
  address: string;
  city: string;
  total: string;
  cod: string;
  items: string;
  weight: string;
  notes: string;
};

export const emptyParcelForm: ParcelFormValues = {
  customer_name: "", phone: "", address: "", city: "", total: "0", cod: "0", items: "1", weight: "0.5", notes: "",
};

const input = "mt-1 w-full rounded-md border bg-background px-2.5 py-1.5 text-sm";

/** Shared create/edit form. `showTotal` is false when editing (order total is fixed). */
export function ParcelForm({
  initial = emptyParcelForm,
  showTotal,
  submitLabel,
  onSubmit,
  onDone,
}: {
  initial?: ParcelFormValues;
  showTotal: boolean;
  submitLabel: string;
  onSubmit: (v: {
    customer_name: string; phone?: string | undefined; address?: string | undefined; city?: string | undefined;
    total: number; cod: number; items: number; weight: number; notes?: string | undefined;
  }) => Promise<unknown>;
  onDone: () => void;
}) {
  const [v, setV] = useState(initial);
  const set = (k: keyof ParcelFormValues) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setV((p) => ({ ...p, [k]: e.target.value }));
  const save = useMutation({
    mutationFn: () =>
      onSubmit({
        customer_name: v.customer_name,
        phone: v.phone || undefined,
        address: v.address || undefined,
        city: v.city || undefined,
        total: Number(v.total),
        cod: Number(v.cod),
        items: Number(v.items),
        weight: Number(v.weight),
        notes: v.notes || undefined,
      }),
    onSuccess: () => { toast.success("Saved"); onDone(); },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <form
      onSubmit={(e) => { e.preventDefault(); save.mutate(); }}
      className="grid max-w-2xl gap-3 rounded-lg border bg-surface p-5 shadow-panel sm:grid-cols-2"
    >
      <label className="text-xs font-medium">Customer name
        <input required minLength={2} maxLength={120} value={v.customer_name} onChange={set("customer_name")} className={input} />
      </label>
      <label className="text-xs font-medium">Phone
        <input maxLength={40} value={v.phone} onChange={set("phone")} className={input} />
      </label>
      <label className="text-xs font-medium sm:col-span-2">Address
        <input maxLength={300} value={v.address} onChange={set("address")} className={input} />
      </label>
      <label className="text-xs font-medium">City
        <input maxLength={80} value={v.city} onChange={set("city")} className={input} />
      </label>
      {showTotal && (
        <label className="text-xs font-medium">Order total (PKR)
          <input type="number" min="0" step="0.01" required value={v.total} onChange={set("total")} className={`${input} num`} />
        </label>
      )}
      <label className="text-xs font-medium">COD amount (PKR)
        <input type="number" min="0" step="0.01" required value={v.cod} onChange={set("cod")} className={`${input} num`} />
      </label>
      <label className="text-xs font-medium">Items
        <input type="number" min="1" step="1" required value={v.items} onChange={set("items")} className={`${input} num`} />
      </label>
      <label className="text-xs font-medium">Weight (kg)
        <input type="number" min="0.01" step="0.01" required value={v.weight} onChange={set("weight")} className={`${input} num`} />
      </label>
      <label className="text-xs font-medium sm:col-span-2">Notes
        <textarea maxLength={500} value={v.notes} onChange={set("notes")} className={input} rows={2} />
      </label>
      <div className="sm:col-span-2">
        <button disabled={save.isPending} className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground disabled:opacity-50">
          {save.isPending ? "Saving…" : submitLabel}
        </button>
      </div>
    </form>
  );
}
