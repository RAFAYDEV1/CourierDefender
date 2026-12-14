import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { createParcel } from "@/lib/ops.functions";
import { AppShell } from "@/components/ops/AppShell";
import { Page, PageHeader } from "@/components/ops/Page";
import { ParcelForm } from "@/components/ops/ParcelForm";
import { useMe } from "@/lib/use-me";

export const Route = createFileRoute("/parcels/new")({
  head: () => ({ meta: [{ title: "New parcel — Parcelo" }] }),
  component: NewParcelPage,
});

function NewParcelPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data: me } = useMe();
  return (
    <AppShell>
      <Page>
        <PageHeader eyebrow="Intake" title="New parcel" description="Create an order and its parcel, ready for dispatch." />
        {me && !me.canWrite ? (
          <p className="text-sm text-muted-foreground">You do not have permission to create parcels.</p>
        ) : (
          <ParcelForm
            showTotal
            submitLabel="Create parcel"
            onSubmit={(v) => createParcel({ data: v }).then((r) => {
              qc.invalidateQueries({ queryKey: ["parcels"] });
              qc.invalidateQueries({ queryKey: ["ready-parcels"] });
              qc.invalidateQueries({ queryKey: ["dashboard"] });
              return r;
            })}
            onDone={() => navigate({ to: "/parcels" })}
          />
        )}
      </Page>
    </AppShell>
  );
}
