import { useState } from "react";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import {
  LayoutDashboard,
  Package,
  Truck,
  Building2,
  Undo2,
  Wallet,
  MessageSquareWarning,
  FileBarChart,
  Menu,
  X,
  LogOut,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useMe } from "@/lib/use-me";
import { ROLE_META } from "@/lib/status";
import { GlobalSearch } from "./GlobalSearch";
import { cn } from "@/lib/utils";

const NAV = [
  {
    section: "Operations",
    items: [
      { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
      { to: "/parcels", label: "Parcels & tracking", icon: Package },
      { to: "/dispatches", label: "Dispatches", icon: Truck },
      { to: "/couriers", label: "Couriers", icon: Building2 },
    ],
  },
  {
    section: "Next phase",
    items: [
      { label: "Returns & reconciliation", icon: Undo2 },
      { label: "Courier payments", icon: Wallet },
      { label: "Complaints", icon: MessageSquareWarning },
      { label: "Reports", icon: FileBarChart },
    ],
  },
] as const;

function Brand() {
  return (
    <div className="flex items-center gap-2.5 px-4 py-4">
      <div className="flex size-7 items-center justify-center rounded-md bg-sidebar-primary text-sidebar-primary-foreground">
        <Package className="size-4" aria-hidden />
      </div>
      <div className="leading-tight">
        <div className="text-[13.5px] font-semibold text-sidebar-accent-foreground">Parcelo</div>
        <div className="text-[11px] text-sidebar-foreground/60">Courier operations</div>
      </div>
    </div>
  );
}

function NavList({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  return (
    <nav className="flex-1 space-y-5 px-2 py-2" aria-label="Main">
      {NAV.map((group) => (
        <div key={group.section}>
          <div className="px-2.5 pb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.09em] text-sidebar-foreground/45">
            {group.section}
          </div>
          <ul className="space-y-0.5">
            {group.items.map((item) => {
              const Icon = item.icon;
              if (!("to" in item)) {
                return (
                  <li key={item.label}>
                    <span
                      aria-disabled
                      className="flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[13px] text-sidebar-foreground/40"
                    >
                      <Icon className="size-4" aria-hidden />
                      <span className="flex-1">{item.label}</span>
                      <span className="rounded-sm border border-sidebar-border px-1 text-[9.5px] uppercase tracking-wider">
                        Soon
                      </span>
                    </span>
                  </li>
                );
              }
              const active = pathname === item.to || pathname.startsWith(item.to + "/");
              return (
                <li key={item.to} className="relative">
                  {active && (
                    <motion.span
                      layoutId="nav-active"
                      className="absolute inset-0 rounded-md bg-sidebar-accent"
                      transition={{ duration: 0.2 }}
                    />
                  )}
                  <Link
                    to={item.to}
                    onClick={onNavigate}
                    className={cn(
                      "relative flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[13px] transition-colors",
                      active
                        ? "font-medium text-sidebar-accent-foreground"
                        : "text-sidebar-foreground hover:text-sidebar-accent-foreground",
                    )}
                  >
                    <Icon className={cn("size-4", active && "text-sidebar-primary")} aria-hidden />
                    {item.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function UserBlock() {
  const { data: me } = useMe();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const signOut = async () => {
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  };
  const role = me?.roles[0];
  return (
    <div className="border-t border-sidebar-border p-3">
      <div className="flex items-center gap-2.5">
        <div className="flex size-8 items-center justify-center rounded-md bg-sidebar-accent text-xs font-semibold text-sidebar-accent-foreground">
          {(me?.name ?? "?").slice(0, 2).toUpperCase()}
        </div>
        <div className="min-w-0 flex-1 leading-tight">
          <div className="truncate text-[12.5px] font-medium text-sidebar-accent-foreground">{me?.name ?? "…"}</div>
          <div className="truncate text-[11px] text-sidebar-foreground/60">
            {role ? ROLE_META[role].label : "Loading role"}
          </div>
        </div>
        <button
          onClick={signOut}
          className="rounded-md p-1.5 text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
          aria-label="Sign out"
          title="Sign out"
        >
          <LogOut className="size-4" />
        </button>
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { data: me } = useMe();

  return (
    <div className="flex min-h-screen bg-background">
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col bg-sidebar lg:flex">
        <Brand />
        <NavList />
        <UserBlock />
      </aside>

      <AnimatePresence>
        {mobileOpen && (
          <>
            <motion.div
              className="fixed inset-0 z-40 bg-foreground/40 lg:hidden"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileOpen(false)}
            />
            <motion.aside
              className="fixed inset-y-0 left-0 z-50 flex w-64 flex-col bg-sidebar lg:hidden"
              initial={{ x: "-100%" }}
              animate={{ x: 0 }}
              exit={{ x: "-100%" }}
              transition={{ duration: 0.22, ease: [0.22, 0.61, 0.36, 1] }}
              role="dialog"
              aria-label="Navigation"
            >
              <div className="flex items-center justify-between">
                <Brand />
                <button
                  className="mr-3 rounded-md p-1.5 text-sidebar-foreground"
                  onClick={() => setMobileOpen(false)}
                  aria-label="Close navigation"
                >
                  <X className="size-5" />
                </button>
              </div>
              <NavList onNavigate={() => setMobileOpen(false)} />
              <UserBlock />
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b bg-background/95 px-4 backdrop-blur md:px-8">
          <button
            className="rounded-md p-1.5 hover:bg-accent lg:hidden"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation"
          >
            <Menu className="size-5" />
          </button>
          <GlobalSearch />
          <div className="ml-auto hidden items-center gap-2 text-xs text-muted-foreground md:flex">
            {me && !me.canWrite && (
              <span className="rounded-sm border bg-muted px-1.5 py-0.5">Read-only access</span>
            )}
          </div>
        </header>
        <main className="flex-1">{children}</main>
      </div>
    </div>
  );
}
