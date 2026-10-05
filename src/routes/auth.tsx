import { useState, useEffect } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { motion } from "motion/react";
import { Package, ShieldAlert, ArrowRight, Loader2, Sparkles, CheckCircle2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Sign in — Parcelo" },
      { name: "description", content: "Sign in to Parcelo courier operations." },
      { property: "og:title", content: "Sign in — Parcelo" },
      { property: "og:description", content: "Sign in to Parcelo courier operations." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AuthPage,
});

function AuthPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [tab, setTab] = useState<"signin" | "signup">("signin");
  const [loading, setLoading] = useState(false);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // If already logged in, redirect to dashboard
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) {
        navigate({ to: "/dashboard", replace: true });
      }
    });
  }, [navigate]);

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!email || !password) {
      setErrorMsg("Please enter both email and password.");
      return;
    }

    setLoading(true);
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (error) {
        // If user does not exist and it is superadmin or demo, suggest sign up
        if (error.message.toLowerCase().includes("invalid login credentials")) {
          setErrorMsg(
            "Invalid credentials. If this is your first time, switch to Create Account below to initialize the profile.",
          );
        } else {
          setErrorMsg(error.message);
        }
        return;
      }

      if (data.session) {
        toast.success("Welcome back!", { description: `Signed in as ${data.user.email}` });
        await qc.invalidateQueries();
        navigate({ to: "/dashboard", replace: true });
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "An unexpected error occurred.");
    } finally {
      setLoading(false);
    }
  };

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!email || !password) {
      setErrorMsg("Please provide an email and password.");
      return;
    }
    if (password.length < 6) {
      setErrorMsg("Password must be at least 6 characters.");
      return;
    }

    setLoading(true);
    try {
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: {
            full_name: fullName.trim() || undefined,
          },
        },
      });

      if (error) {
        if (
          error.message.toLowerCase().includes("weak") ||
          error.message.toLowerCase().includes("known") ||
          error.message.toLowerCase().includes("leaked") ||
          error.message.toLowerCase().includes("easy to guess")
        ) {
          setErrorMsg(
            "Supabase's breach-protection is blocking this password. " +
              "Either disable \"Leaked password protection\" in Supabase → Authentication → Sign In/Up, " +
              "or use a more unique password (e.g. Parcelo@2026!).",
          );
        } else {
          setErrorMsg(error.message);
        }
        return;
      }

      if (data.session) {
        const isSuperAdmin = email.trim().toLowerCase() === "superadmin@mybusiness.com";
        toast.success("Account created successfully!", {
          description: isSuperAdmin
            ? "Assigned role: Super Admin (Full permissions)"
            : "Assigned role: Viewer (Read-only access)",
        });
        await qc.invalidateQueries();
        navigate({ to: "/dashboard", replace: true });
      } else {
        toast.info("Account registered! You can now sign in.");
        setTab("signin");
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to create account.");
    } finally {
      setLoading(false);
    }
  };

  const fillSuperAdmin = () => {
    setEmail("superadmin@mybusiness.com");
    setPassword("Parcelo@Sup3r2026!");
    setFullName("Super Admin");
    setErrorMsg(null);
    toast.info("Prefilled Super Admin credentials", {
      description: "Click 'Sign In' or switch to 'Create Account' if not registered yet.",
    });
  };

  const fillViewer = () => {
    setEmail("viewer@mybusiness.com");
    setPassword("Parcelo@View3r2026!");
    setFullName("Operations Viewer");
    setErrorMsg(null);
    toast.info("Prefilled Viewer credentials");
  };

  return (
    <div className="flex min-h-screen bg-background">
      {/* Visual Side Banner (Desktop) */}
      <div className="hidden lg:flex lg:w-1/2 flex-col justify-between bg-sidebar p-12 text-sidebar-foreground border-r border-sidebar-border relative overflow-hidden">
        <div className="absolute inset-0 bg-radial from-primary/10 via-transparent to-transparent pointer-events-none" />

        <div className="relative z-10">
          <div className="flex items-center gap-3">
            <div className="flex size-10 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-md">
              <Package className="size-5" />
            </div>
            <div>
              <div className="text-xl font-bold tracking-tight text-sidebar-accent-foreground">
                Parcelo
              </div>
              <div className="text-xs text-sidebar-foreground/60">Courier Operations Platform</div>
            </div>
          </div>
        </div>

        <div className="relative z-10 max-w-lg space-y-6">
          <div className="inline-flex items-center gap-2 rounded-full border border-sidebar-border bg-sidebar-accent/50 px-3 py-1 text-xs text-sidebar-foreground/80">
            <Sparkles className="size-3.5 text-primary" />
            <span>Multi-carrier logistics & tracking telemetry</span>
          </div>

          <h2 className="text-3xl font-semibold tracking-tight text-sidebar-accent-foreground leading-tight">
            Precision control across your entire delivery lifecycle.
          </h2>

          <p className="text-sm text-sidebar-foreground/70 leading-relaxed">
            Dispatch batches to TCS, Leopards, Trax, and M&P in one safe step. Audit status
            timelines, protect COD cashflow, and catch delivery failures before customers do.
          </p>

          <div className="grid grid-cols-2 gap-4 pt-4 border-t border-sidebar-border/50 text-xs">
            <div className="flex items-center gap-2 text-sidebar-foreground/80">
              <CheckCircle2 className="size-4 text-success" />
              <span>Full Status Audit Timeline</span>
            </div>
            <div className="flex items-center gap-2 text-sidebar-foreground/80">
              <CheckCircle2 className="size-4 text-success" />
              <span>Atomic Batch Dispatching</span>
            </div>
            <div className="flex items-center gap-2 text-sidebar-foreground/80">
              <CheckCircle2 className="size-4 text-success" />
              <span>Granular Role Protection</span>
            </div>
            <div className="flex items-center gap-2 text-sidebar-foreground/80">
              <CheckCircle2 className="size-4 text-success" />
              <span>Database-Backed Telemetry</span>
            </div>
          </div>
        </div>

        <div className="relative z-10 text-xs text-sidebar-foreground/40">
          Parcelo Operations &copy; {new Date().getFullYear()} — Enterprise Logistics
        </div>
      </div>

      {/* Auth Form Card */}
      <div className="flex flex-1 flex-col justify-center px-4 py-12 sm:px-6 lg:px-16 xl:px-24">
        <div className="mx-auto w-full max-w-sm">
          {/* Mobile Header */}
          <div className="mb-8 lg:hidden flex items-center gap-3">
            <div className="flex size-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <Package className="size-5" />
            </div>
            <div>
              <div className="text-lg font-bold tracking-tight text-foreground">Parcelo</div>
              <div className="text-xs text-muted-foreground">Courier Operations</div>
            </div>
          </div>

          <div className="mb-6">
            <h1 className="text-2xl font-bold tracking-tight text-foreground">
              {tab === "signin" ? "Sign in to operations" : "Create staff account"}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {tab === "signin"
                ? "Enter your credentials to access the ops dashboard"
                : "Register a new operator or viewer account"}
            </p>
          </div>

          {/* Tab Switcher */}
          <div className="mb-6 flex rounded-lg border bg-muted/40 p-1">
            <button
              type="button"
              onClick={() => {
                setTab("signin");
                setErrorMsg(null);
              }}
              className={`flex-1 rounded-md py-1.5 text-xs font-medium transition-all ${
                tab === "signin"
                  ? "bg-surface text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setTab("signup");
                setErrorMsg(null);
              }}
              className={`flex-1 rounded-md py-1.5 text-xs font-medium transition-all ${
                tab === "signup"
                  ? "bg-surface text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Create Account
            </button>
          </div>

          {errorMsg && (
            <motion.div
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              className="mb-4 rounded-md border border-danger/25 bg-danger-soft p-3 text-xs text-danger"
              role="alert"
            >
              {errorMsg}
            </motion.div>
          )}

          <form onSubmit={tab === "signin" ? handleSignIn : handleSignUp} className="space-y-4">
            {tab === "signup" && (
              <div>
                <label className="block text-xs font-medium text-foreground mb-1.5">
                  Full Name
                </label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Abdur Rafay"
                  className="h-9 w-full rounded-md border bg-surface px-3 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-foreground mb-1.5">Work Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="superadmin@mybusiness.com"
                className="h-9 w-full rounded-md border bg-surface px-3 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-xs font-medium text-foreground">Password</label>
              </div>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="h-9 w-full rounded-md border bg-surface px-3 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>

            {tab === "signup" && (
              <div className="rounded-md border border-primary/20 bg-primary/5 p-3 text-xs text-muted-foreground space-y-1">
                <div className="font-semibold text-foreground flex items-center gap-1.5">
                  <ShieldAlert className="size-3.5 text-primary" />
                  <span>Role Assignment Note</span>
                </div>
                <p>
                  Signing up as{" "}
                  <strong className="text-foreground">superadmin@mybusiness.com</strong>{" "}
                  automatically grants <strong className="text-foreground">Super Admin</strong>{" "}
                  privileges. Other addresses begin with read-only Viewer access.
                </p>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90 transition-colors disabled:opacity-60 shadow-xs"
            >
              {loading ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  <span>{tab === "signin" ? "Signing in..." : "Creating account..."}</span>
                </>
              ) : (
                <>
                  <span>
                    {tab === "signin" ? "Sign In to Dashboard" : "Register Staff Account"}
                  </span>
                  <ArrowRight className="size-4" />
                </>
              )}
            </button>
          </form>

          {/* Quick Demo Pre-fills */}
          <div className="mt-8 border-t pt-5">
            <div className="mb-2.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Demo Test Shortcuts
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={fillSuperAdmin}
                className="flex flex-col items-start rounded-md border bg-surface p-2 text-left hover:bg-accent transition-colors"
              >
                <span className="text-xs font-semibold text-foreground">Super Admin</span>
                <span className="text-[10px] text-muted-foreground truncate w-full">
                  superadmin@...
                </span>
              </button>
              <button
                type="button"
                onClick={fillViewer}
                className="flex flex-col items-start rounded-md border bg-surface p-2 text-left hover:bg-accent transition-colors"
              >
                <span className="text-xs font-semibold text-foreground">Viewer (Read-only)</span>
                <span className="text-[10px] text-muted-foreground truncate w-full">
                  viewer@...
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
