import { useEffect } from "react";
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
  ShieldCheck,
  Plus,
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
      { to: "/returns", label: "Returns & reconciliation", icon: Undo2 },
<<<<<<< HEAD
=======
      { to: "/payments", label: "Courier payments", icon: Wallet },
>>>>>>> 0ec28a9e3851e18d28d65aa234a7b56f1046beaf
    ],
  },
  {
    section: "Next phase",
    items: [
<<<<<<< HEAD
      { label: "Courier payments", icon: Wallet },
=======
>>>>>>> 0ec28a9e3851e18d28d65aa234a7b56f1046beaf
      { label: "Complaints", icon: MessageSquareWarning },
      { label: "Reports", icon: FileBarChart },
    ],
  },
] as const;

function Brand() {
  return (
    <div className="flex items-center gap-3 px-4 py-4 border-b border-sidebar-border/60">
      <div className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm">
        <Package className="size-4" aria-hidden />
      </div>
      <div className="leading-tight">
        <div className="flex items-center gap-1.5 text-[13.5px] font-semibold text-sidebar-accent-foreground tracking-tight">
          Parcelo
          <span className="rounded bg-primary/20 text-sidebar-primary px-1 py-0.2 text-[9px] font-mono uppercase font-bold tracking-wider">
            Ops
          </span>
        </div>
        <div className="text-[11px] text-sidebar-foreground/60">Courier Operations & Defense</div>
      </div>
    </div>
  );
}

function NavList({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  return (
    <nav className="flex-1 space-y-5 px-3 py-3 overflow-y-auto" aria-label="Main navigation">
      {NAV.map((group) => (
        <div key={group.section}>
          <div className="px-2.5 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.09em] text-sidebar-foreground/45">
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
                      className="flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[13px] text-sidebar-foreground/40 cursor-not-allowed select-none"
                    >
                      <Icon className="size-4" aria-hidden />
                      <span className="flex-1">{item.label}</span>
                      <span className="rounded border border-sidebar-border/60 px-1 py-0.2 text-[9px] uppercase tracking-wider text-sidebar-foreground/40">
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
                      className="absolute inset-0 rounded-md bg-sidebar-accent shadow-xs"
                      transition={{ duration: 0.18 }}
                    />
                  )}
                  <Link
                    to={item.to}
                    onClick={onNavigate}
                    className={cn(
                      "relative flex items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px] transition-colors",
                      active
                        ? "font-medium text-sidebar-accent-foreground"
                        : "text-sidebar-foreground hover:text-sidebar-accent-foreground hover:bg-sidebar-accent/50",
                    )}
                  >
                    <Icon
                      className={cn(
                        "size-4",
                        active ? "text-sidebar-primary" : "text-sidebar-foreground/70",
                      )}
                      aria-hidden
                    />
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

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (!data.session) navigate({ to: "/auth", replace: true });
    });
  }, [navigate]);

  const signOut = async () => {
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  };

  const role = me?.roles[0];
  const initials = me?.name ? me.name.slice(0, 2).toUpperCase() : "U";

  return (
    <div className="border-t border-sidebar-border/70 p-3 bg-sidebar/80">
      <div className="flex items-center gap-2.5">
        <div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-sidebar-accent font-mono text-xs font-semibold text-sidebar-accent-foreground border border-sidebar-border">
          {initials}
        </div>
        <div className="min-w-0 flex-1 leading-tight">
          <div className="truncate text-[12.5px] font-medium text-sidebar-accent-foreground">
            {me?.name ?? me?.email ?? "User"}
          </div>
          <div className="truncate text-[11px] text-sidebar-foreground/60 flex items-center gap-1">
            {role === "super_admin" && (
              <ShieldCheck className="size-3 text-sidebar-primary inline" />
            )}
            <span>{role ? (ROLE_META[role]?.label ?? role) : "Loading role"}</span>
          </div>
        </div>
        <button
          onClick={signOut}
          className="rounded-md p-1.5 text-sidebar-foreground/60 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground transition-colors"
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
    <div className="flex min-h-screen bg-background text-foreground antialiased">
      {/* Desktop Sidebar */}
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col bg-sidebar border-r border-sidebar-border/60 lg:flex z-20">
        <Brand />
        <NavList />
        <UserBlock />
      </aside>

      {/* Mobile Drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <>
            <motion.div
              className="fixed inset-0 z-40 bg-foreground/50 backdrop-blur-xs lg:hidden"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileOpen(false)}
            />
            <motion.aside
              className="fixed inset-y-0 left-0 z-50 flex w-72 flex-col bg-sidebar shadow-2xl lg:hidden"
              initial={{ x: "-100%" }}
              animate={{ x: 0 }}
              exit={{ x: "-100%" }}
              transition={{ duration: 0.22, ease: [0.22, 0.61, 0.36, 1] }}
              role="dialog"
              aria-label="Mobile Navigation"
            >
              <div className="flex items-center justify-between pr-2">
                <Brand />
                <button
                  className="rounded-md p-1.5 text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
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

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b bg-background/95 px-4 backdrop-blur md:px-8">
          <div className="flex items-center gap-3 flex-1 min-w-0">
            <button
              className="rounded-md p-1.5 hover:bg-accent text-muted-foreground hover:text-foreground lg:hidden"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation"
            >
              <Menu className="size-5" />
            </button>
            <GlobalSearch />
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {me &&
              (me.canWrite ? (
                <Link
                  to="/dispatches/new"
                  className="hidden sm:inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90 transition-colors shadow-xs"
                >
                  <Plus className="size-3.5" />
                  <span>New Dispatch</span>
                </Link>
              ) : (
                <span className="rounded-sm border border-warning/30 bg-warning-soft text-warning px-2 py-0.5 text-xs font-medium">
                  Read-only Viewer
                </span>
              ))}
          </div>
        </header>

        <main className="flex-1">{children}</main>
      </div>
    </div>
  );
}
