import { useEffect, useState } from "react";
import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { Package, ArrowRight, Loader2, ShieldCheck, Truck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Parcelo — Courier Operations" },
      { name: "description", content: "Track parcels, dispatches, deliveries and returns across couriers." },
      { property: "og:title", content: "Parcelo — Courier Operations" },
      { property: "og:description", content: "Track parcels, dispatches, deliveries and returns across couriers." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Index,
});

function Index() {
  const navigate = useNavigate();
  const [checking, setChecking] = useState(true);
  const [hasSession, setHasSession] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) {
        setHasSession(true);
        navigate({ to: "/dashboard" as any, replace: true });
      } else {
        setChecking(false);
      }
    });
  }, [navigate]);

  if (checking) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-background px-4">
        <div className="flex size-12 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-md mb-4 animate-pulse">
          <Package className="size-6" />
        </div>
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin text-primary" />
          <span>Connecting to operations...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background px-4 text-center">
      <div className="max-w-md space-y-6">
        <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-lg">
          <Package className="size-7" />
        </div>

        <div>
          <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">Parcelo</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Courier operations, carrier telemetry, and automated delivery protection platform.
          </p>
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row sm:justify-center">
          <Link
            to="/auth"
            className="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-primary px-5 text-sm font-medium text-primary-foreground hover:bg-primary/90 transition-colors shadow-xs"
          >
            <span>Sign In to Operations</span>
            <ArrowRight className="size-4" />
          </Link>
          <Link
            to="/dashboard"
            className="inline-flex h-10 items-center justify-center gap-2 rounded-md border bg-surface px-5 text-sm font-medium text-foreground hover:bg-accent transition-colors"
          >
            <Truck className="size-4 text-muted-foreground" />
            <span>Open Dashboard</span>
          </Link>
        </div>

        <div className="pt-6 border-t text-xs text-muted-foreground flex items-center justify-center gap-4">
          <span className="flex items-center gap-1.5">
            <ShieldCheck className="size-3.5 text-success" />
            <span>Secure sign-in</span>
          </span>
          <span>·</span>
          <span>460 Demo Shipments</span>
          <span>·</span>
          <span>6 Active Carriers</span>
        </div>
      </div>
    </div>
  );
}
