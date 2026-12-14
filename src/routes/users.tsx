import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { listUsers, setUserRole } from "@/lib/ops.functions";
import { AppShell } from "@/components/ops/AppShell";
import { Page, PageHeader, ErrorState, TableSkeleton } from "@/components/ops/Page";
import { ROLE_META, type AppRole } from "@/lib/status";
import { useMe } from "@/lib/use-me";

export const Route = createFileRoute("/users")({
  head: () => ({ meta: [{ title: "Users & roles — Parcelo" }] }),
  component: UsersPage,
});

function UsersPage() {
  const { data: me } = useMe();
  const qc = useQueryClient();
  const isAdmin = !!me?.roles.includes("super_admin");
  const q = useQuery({ queryKey: ["users"], queryFn: () => listUsers(), enabled: isAdmin });
  const change = useMutation({
    mutationFn: (v: { id: string; role: AppRole }) => setUserRole({ data: v }),
    onSuccess: () => { toast.success("Role updated"); qc.invalidateQueries({ queryKey: ["users"] }); },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <AppShell>
      <Page>
        <PageHeader eyebrow="Administration" title="Users & roles" description="Assign access levels to team members." />
        {me && !isAdmin && <p className="text-sm text-muted-foreground">Only a super admin can manage users.</p>}
        {q.isLoading && <TableSkeleton rows={5} cols={3} />}
        {q.isError && <ErrorState message={(q.error as Error).message} />}
        {q.data && (
          <div className="data-panel overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b bg-muted/40 text-xs text-muted-foreground">
                <tr><th className="px-4 py-2.5">Name</th><th className="px-3 py-2.5">Email</th><th className="px-3 py-2.5">Role</th></tr>
              </thead>
              <tbody className="divide-y">
                {q.data.map((u) => (
                  <tr key={u.id}>
                    <td className="px-4 py-2.5 font-medium">{u.full_name ?? "—"}</td>
                    <td className="px-3 py-2.5 text-muted-foreground">{u.email}</td>
                    <td className="px-3 py-2.5">
                      <select
                        value={u.role}
                        disabled={change.isPending || u.id === me?.id}
                        onChange={(e) => change.mutate({ id: u.id, role: e.target.value as AppRole })}
                        className="rounded-md border bg-background px-2 py-1 text-sm"
                        title={ROLE_META[u.role].description}
                      >
                        {(Object.keys(ROLE_META) as AppRole[]).map((r) => (
                          <option key={r} value={r}>{ROLE_META[r].label}</option>
                        ))}
                      </select>
                    </td>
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
