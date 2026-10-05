import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Building2,
  Plus,
  Edit,
  Phone,
  Mail,
  User,
  Power,
  PowerOff,
  ExternalLink,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Loader2,
  Check,
} from "lucide-react";
import { listCouriers, saveCourier, setCourierStatus } from "@/lib/ops.functions";
import { AppShell } from "@/components/ops/AppShell";
import { Page, PageHeader, EmptyState, ErrorState, TableSkeleton } from "@/components/ops/Page";
import { formatPkr, formatNumber } from "@/lib/format";
import { useMe } from "@/lib/use-me";
import { toast } from "sonner";

export const Route = createFileRoute("/couriers")({
  head: () => ({
    meta: [
      { title: "Couriers — Parcelo" },
      { name: "description", content: "Manage courier companies and performance." },
      { property: "og:title", content: "Couriers — Parcelo" },
      { property: "og:description", content: "Manage courier companies and performance." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: CouriersPage,
});

type CourierForm = {
  id?: string;
  name: string;
  code: string;
  contact_person: string;
  phone: string;
  email: string;
  payment_terms: string;
  notes: string;
};

const initialForm: CourierForm = {
  name: "",
  code: "",
  contact_person: "",
  phone: "",
  email: "",
  payment_terms: "",
  notes: "",
};

function CouriersPage() {
  const qc = useQueryClient();
  const { data: me } = useMe();
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<CourierForm>(initialForm);

  const {
    data: couriers,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ["couriers"],
    queryFn: () => listCouriers(),
  });

  const saveMutation = useMutation({
    mutationFn: async (payload: CourierForm) => {
      return saveCourier({
        data: {
          id: payload.id,
          name: payload.name.trim(),
          code: payload.code.trim().toUpperCase(),
          contact_person: payload.contact_person.trim() || null,
          phone: payload.phone.trim() || null,
          email: payload.email.trim() || null,
          payment_terms: payload.payment_terms.trim() || null,
          notes: payload.notes.trim() || null,
        },
      });
    },
    onSuccess: () => {
      toast.success(form.id ? "Courier partner updated" : "Courier partner added");
      qc.invalidateQueries({ queryKey: ["couriers"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      setModalOpen(false);
      setForm(initialForm);
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : "Failed to save courier");
    },
  });

  const toggleStatusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: "active" | "inactive" }) => {
      return setCourierStatus({ data: { id, status } });
    },
    onSuccess: (_, vars) => {
      toast.success(`Courier set to ${vars.status}`);
      qc.invalidateQueries({ queryKey: ["couriers"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : "Failed to update courier status");
    },
  });

  const openEdit = (c: NonNullable<typeof couriers>[number]) => {
    setForm({
      id: c.id,
      name: c.name,
      code: c.code,
      contact_person: c.contact_person || "",
      phone: c.phone || "",
      email: c.email || "",
      payment_terms: c.payment_terms || "",
      notes: c.notes || "",
    });
    setModalOpen(true);
  };

  const openNew = () => {
    setForm(initialForm);
    setModalOpen(true);
  };

  return (
    <AppShell>
      <Page>
        <PageHeader
          eyebrow="Carrier Operations & SLAs"
          title="Couriers & Delivery Partners"
          description="Manage contracted logistics partners, active routing status, and delivery SLAs"
          actions={
            me?.canWrite && (
              <button
                onClick={openNew}
                className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90 transition-colors shadow-xs"
              >
                <Plus className="size-3.5" />
                <span>Add Carrier</span>
              </button>
            )
          }
        />

        {isLoading && <TableSkeleton rows={6} cols={4} />}

        {isError && (
          <ErrorState
            message={error instanceof Error ? error.message : "Failed to load couriers."}
            onRetry={() => refetch()}
          />
        )}

        {couriers && (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {couriers.map((c) => {
              const successRate =
                c.stats.total > 0 ? Math.round((c.stats.delivered / c.stats.total) * 100) : 0;
              const isActive = c.status === "active";

              return (
                <div
                  key={c.id}
                  className={`rounded-lg border bg-surface p-5 shadow-panel transition-all ${
                    !isActive ? "opacity-75 bg-muted/20" : ""
                  }`}
                >
                  {/* Card Header */}
                  <div className="flex items-start justify-between gap-3 border-b pb-3">
                    <div className="flex items-center gap-2.5">
                      <div className="flex size-9 items-center justify-center rounded-lg bg-muted border font-mono text-xs font-bold text-foreground">
                        {c.code}
                      </div>
                      <div>
                        <div className="font-semibold text-foreground text-sm flex items-center gap-2">
                          <span>{c.name}</span>
                          <span
                            className={`rounded px-1.5 py-0.2 text-[10px] font-semibold uppercase tracking-wider ${
                              isActive
                                ? "bg-success-soft text-success border border-success/30"
                                : "bg-muted text-muted-foreground border border-border"
                            }`}
                          >
                            {c.status}
                          </span>
                        </div>
                        {c.payment_terms && (
                          <div className="text-[11px] text-muted-foreground mt-0.5">
                            Terms: {c.payment_terms}
                          </div>
                        )}
                      </div>
                    </div>

                    {me?.canWrite && (
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => openEdit(c)}
                          className="rounded p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                          title="Edit carrier details"
                        >
                          <Edit className="size-3.5" />
                        </button>
                        <button
                          onClick={() =>
                            toggleStatusMutation.mutate({
                              id: c.id,
                              status: isActive ? "inactive" : "active",
                            })
                          }
                          className={`rounded p-1.5 transition-colors ${
                            isActive
                              ? "text-muted-foreground hover:text-danger hover:bg-danger-soft"
                              : "text-muted-foreground hover:text-success hover:bg-success-soft"
                          }`}
                          title={isActive ? "Deactivate carrier" : "Activate carrier"}
                        >
                          {isActive ? (
                            <PowerOff className="size-3.5" />
                          ) : (
                            <Power className="size-3.5" />
                          )}
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Contact Info */}
                  <div className="py-3 text-xs space-y-1.5 text-muted-foreground border-b">
                    {c.contact_person && (
                      <div className="flex items-center gap-2 text-foreground">
                        <User className="size-3 text-muted-foreground" />
                        <span>{c.contact_person}</span>
                      </div>
                    )}
                    {c.phone && (
                      <div className="flex items-center gap-2 font-mono">
                        <Phone className="size-3 text-muted-foreground" />
                        <span>{c.phone}</span>
                      </div>
                    )}
                    {c.email && (
                      <div className="flex items-center gap-2">
                        <Mail className="size-3 text-muted-foreground" />
                        <span className="truncate">{c.email}</span>
                      </div>
                    )}
                  </div>

                  {/* Operational Stats Grid */}
                  <div className="grid grid-cols-3 gap-2 py-3 text-center border-b">
                    <div>
                      <div className="text-[10px] text-muted-foreground">Volume</div>
                      <div className="num font-bold text-foreground text-sm mt-0.5">
                        {formatNumber(c.stats.total)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-muted-foreground">Delivered</div>
                      <div className="num font-bold text-success text-sm mt-0.5">
                        {successRate}%
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-muted-foreground">Avg Days</div>
                      <div className="num font-bold text-foreground text-sm mt-0.5">
                        {c.stats.avg_delivery_days ? `${c.stats.avg_delivery_days}d` : "—"}
                      </div>
                    </div>
                  </div>

                  {/* Financial & Exception Bar */}
                  <div className="pt-3 text-xs flex items-center justify-between">
                    <div>
                      <div className="text-[10px] text-muted-foreground">Outstanding Fees</div>
                      <div className="num font-bold text-warning text-xs mt-0.5">
                        {formatPkr(c.stats.outstanding, { compact: true })}
                      </div>
                    </div>

                    <Link
                      to="/parcels"
                      search={{ courier: c.id } as any}
                      className="inline-flex items-center gap-1 rounded border px-2.5 py-1 text-xs font-medium text-foreground hover:bg-accent transition-colors"
                    >
                      <span>View Parcels</span>
                      <ExternalLink className="size-3" />
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Add / Edit Modal */}
        {modalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/40 backdrop-blur-xs p-4">
            <div className="w-full max-w-lg rounded-lg border bg-surface p-5 shadow-raised">
              <div className="mb-4">
                <h2 className="text-base font-semibold text-foreground">
                  {form.id ? "Edit Courier Partner" : "Add New Courier Partner"}
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Contract details, contact person, and billing terms
                </p>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  saveMutation.mutate(form);
                }}
                className="space-y-3.5"
              >
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-foreground mb-1">
                      Carrier Name <span className="text-danger">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={form.name}
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                      placeholder="e.g. TCS Express"
                      className="h-8 w-full rounded-md border bg-surface px-2.5 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-foreground mb-1">
                      Carrier Code (2-8 chars) <span className="text-danger">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={8}
                      value={form.code}
                      onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
                      placeholder="e.g. TCS"
                      className="h-8 w-full rounded-md border bg-surface px-2.5 font-mono text-xs uppercase text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-foreground mb-1">
                      Contact Person
                    </label>
                    <input
                      type="text"
                      value={form.contact_person}
                      onChange={(e) => setForm({ ...form, contact_person: e.target.value })}
                      placeholder="Account Manager"
                      className="h-8 w-full rounded-md border bg-surface px-2.5 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-foreground mb-1">
                      Phone Number
                    </label>
                    <input
                      type="text"
                      value={form.phone}
                      onChange={(e) => setForm({ ...form, phone: e.target.value })}
                      placeholder="021-111-123-456"
                      className="h-8 w-full rounded-md border bg-surface px-2.5 font-mono text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-foreground mb-1">Email</label>
                    <input
                      type="email"
                      value={form.email}
                      onChange={(e) => setForm({ ...form, email: e.target.value })}
                      placeholder="corporate@tcs.com"
                      className="h-8 w-full rounded-md border bg-surface px-2.5 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-foreground mb-1">
                      Payment Terms
                    </label>
                    <input
                      type="text"
                      value={form.payment_terms}
                      onChange={(e) => setForm({ ...form, payment_terms: e.target.value })}
                      placeholder="e.g. Net 15, Weekly COD"
                      className="h-8 w-full rounded-md border bg-surface px-2.5 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-foreground mb-1">Notes</label>
                  <textarea
                    rows={2}
                    value={form.notes}
                    onChange={(e) => setForm({ ...form, notes: e.target.value })}
                    placeholder="API keys, account credentials, SLA agreements..."
                    className="w-full rounded-md border bg-surface p-2 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </div>

                <div className="flex items-center justify-end gap-2 pt-3 border-t">
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="rounded-md border px-3 py-1.5 text-xs font-medium text-foreground hover:bg-accent"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={saveMutation.isPending || !form.name || !form.code}
                    className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50 shadow-xs"
                  >
                    {saveMutation.isPending ? (
                      <>
                        <Loader2 className="size-3.5 animate-spin" />
                        <span>Saving...</span>
                      </>
                    ) : (
                      <>
                        <Check className="size-3.5" />
                        <span>Save Carrier</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </Page>
    </AppShell>
  );
}
