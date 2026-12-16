import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { createOrganization } from "@/lib/ops.functions";

/** Shown instead of the app until the signed-in user belongs to an organization. */
export function Onboarding({ email }: { email: string }) {
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const create = useMutation({
    mutationFn: () => createOrganization({ data: { name } }),
    onSuccess: () => { toast.success("Organization created"); qc.invalidateQueries(); },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <div className="mx-auto max-w-md p-8">
      <h1 className="text-xl font-semibold">Welcome to Parcelo</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Your account ({email}) isn't part of an organization yet. Create one to get started, or ask an
        organization's super admin to add you using this email address.
      </p>
      <form onSubmit={(e) => { e.preventDefault(); create.mutate(); }} className="mt-5 space-y-3">
        <label className="block text-xs font-medium">Organization name
          <input required minLength={2} maxLength={120} value={name} onChange={(e) => setName(e.target.value)}
            className="mt-1 w-full rounded-md border bg-background px-2.5 py-1.5 text-sm" />
        </label>
        <button disabled={create.isPending} className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground disabled:opacity-50">
          {create.isPending ? "Creating…" : "Create organization"}
        </button>
      </form>
    </div>
  );
}
