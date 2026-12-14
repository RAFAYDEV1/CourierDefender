import { createFileRoute, useNavigate, useParams } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getParcel, updateParcel } from "@/lib/ops.functions";
import { AppShell } from "@/components/ops/AppShell";
import { Page, PageHeader, ErrorState, TableSkeleton } from "@/components/ops/Page";
import { ParcelForm } from "@/components/ops/ParcelForm";

export const Route = createFileRoute("/parcels/edit/$id")({
  head: () => ({ meta: [{ title: "Edit parcel — Parcelo" }] }),
  component: EditParcelPage,
});

function EditParcelPage() {
  const { id } = useParams({ from: "/parcels/edit/$id" });
  const navigate = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["parcel", id], queryFn: () => getParcel({ data: { id } }) });
  const p = q.data?.parcel;
  const o = p?.orders;
  const editable = p && ["pending", "ready_for_dispatch"].includes(p.status);
  return (
    <AppShell>
      <Page>
        <PageHeader eyebrow="Intake" title={`Edit ${p?.parcel_no ?? "parcel"}`} description="Only pre-dispatch parcels can be edited." />
        {q.isLoading && <TableSkeleton rows={4} cols={2} />}
        {q.isError && <ErrorState message={(q.error as Error).message} />}
        {p && !editable && <p className="text-sm text-muted-foreground">This parcel has been dispatched and can no longer be edited.</p>}
        {p && editable && (
          <ParcelForm
            showTotal={false}
            submitLabel="Save changes"
            initial={{
              customer_name: o?.customer_name ?? "", phone: o?.customer_phone ?? "",
              address: o?.customer_address ?? "", city: o?.city ?? "", total: "0",
              cod: String(p.cod_amount), items: String(p.item_count), weight: String(p.weight_kg), notes: p.notes ?? "",
            }}
            onSubmit={(v) => updateParcel({ data: { id, ...v } })}
            onDone={() => {
              qc.invalidateQueries({ queryKey: ["parcel", id] });
              qc.invalidateQueries({ queryKey: ["parcels"] });
              navigate({ to: "/parcels/$id", params: { id } });
            }}
          />
        )}
      </Page>
    </AppShell>
  );
}
