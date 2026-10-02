import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { AnimatePresence, motion } from "motion/react";
import { Search, Package, ShoppingBag, Truck, Building2, Loader2 } from "lucide-react";
import { globalSearch } from "@/lib/ops.functions";
import { useDebounced } from "@/lib/use-me";
import { dropdown } from "@/lib/motion-presets";
import { StatusBadge } from "./StatusBadge";
import { formatDate } from "@/lib/format";

type Item = { key: string; label: string; sub?: React.ReactNode; go: () => void };

export function GlobalSearch() {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const debounced = useDebounced(q.trim(), 250);
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  const { data, isFetching, isError } = useQuery({
    queryKey: ["global-search", debounced],
    queryFn: () => globalSearch({ data: { q: debounced } }),
    enabled: debounced.length >= 2,
    staleTime: 15_000,
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        inputRef.current?.focus();
        setOpen(true);
      }
    };
    const onClick = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onClick);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onClick);
    };
  }, []);

  const close = () => {
    setOpen(false);
    setQ("");
    inputRef.current?.blur();
  };

  const groups: { title: string; icon: typeof Package; items: Item[] }[] = data
    ? [
        {
          title: "Parcels",
          icon: Package,
          items: data.parcels.map((p) => ({
            key: `p-${p.id}`,
            label: p.parcel_no,
            sub: (
              <span className="flex items-center gap-2">
                <span>{p.customer_name}</span>
                {p.tracking_number && (
                  <span className="num font-mono text-[11px] text-muted-foreground">
                    {p.tracking_number}
                  </span>
                )}
                <StatusBadge status={p.status} />
              </span>
            ),
            go: () => navigate({ to: "/parcels/$id", params: { id: p.id } }),
          })),
        },
        {
          title: "Orders",
          icon: ShoppingBag,
          items: data.orders.map((o) => ({
            key: `o-${o.id}`,
            label: o.order_no,
            sub: `${o.customer_name}${o.city ? ` · ${o.city}` : ""}`,
            go: () =>
              o.parcel_id
                ? navigate({ to: "/parcels/$id", params: { id: o.parcel_id } })
                : navigate({ to: "/parcels" }),
          })),
        },
        {
          title: "Dispatches",
          icon: Truck,
          items: data.batches.map((b) => ({
            key: `b-${b.id}`,
            label: b.batch_no,
            sub: `${b.courier_name} · ${formatDate(b.dispatch_date)}`,
            go: () => navigate({ to: "/dispatches/$id", params: { id: b.id } }),
          })),
        },
        {
          title: "Couriers",
          icon: Building2,
          items: data.couriers.map((c) => ({
            key: `c-${c.id}`,
            label: c.name,
            sub: c.code,
            go: () => navigate({ to: "/couriers" }),
          })),
        },
      ].filter((g) => g.items.length)
    : [];
  const flat = groups.flatMap((g) => g.items);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") return close();
    if (!flat.length) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => (a + 1) % flat.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => (a - 1 + flat.length) % flat.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      flat[active]?.go();
      close();
    }
  };

  const showPanel = open && debounced.length >= 2;
  let idx = -1;

  return (
    <div ref={wrapRef} className="relative w-full max-w-md">
      <label className="relative flex items-center">
        <span className="sr-only">Search parcels, orders, tracking numbers, couriers</span>
        <Search
          className="pointer-events-none absolute left-2.5 size-4 text-muted-foreground"
          aria-hidden
        />
        <input
          ref={inputRef}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
            setActive(0);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          placeholder="Search parcel, order, tracking, customer…"
          className="h-9 w-full rounded-md border bg-surface pl-8 pr-14 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring/40"
          role="combobox"
          aria-expanded={showPanel}
          aria-controls="global-search-results"
        />
        <kbd className="pointer-events-none absolute right-2 hidden rounded border bg-muted px-1.5 text-[10px] text-muted-foreground sm:block">
          Ctrl K
        </kbd>
      </label>

      <AnimatePresence>
        {showPanel && (
          <motion.div
            {...dropdown}
            id="global-search-results"
            role="listbox"
            className="absolute left-0 right-0 top-11 z-50 max-h-[70vh] overflow-y-auto rounded-lg border bg-popover p-1 shadow-raised"
          >
            {isFetching && !data && (
              <div className="flex items-center gap-2 px-3 py-4 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin" /> Searching…
              </div>
            )}
            {isError && (
              <div className="px-3 py-4 text-sm text-danger">Search is unavailable right now.</div>
            )}
            {data && flat.length === 0 && (
              <div className="px-3 py-6 text-center text-sm text-muted-foreground">
                No matches for “{debounced}”.
              </div>
            )}
            {groups.map((g) => (
              <div key={g.title} className="py-1">
                <div className="px-2.5 pb-1 pt-1.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                  {g.title}
                </div>
                {g.items.map((it) => {
                  idx += 1;
                  const i = idx;
                  return (
                    <button
                      key={it.key}
                      role="option"
                      aria-selected={i === active}
                      onMouseEnter={() => setActive(i)}
                      onClick={() => {
                        it.go();
                        close();
                      }}
                      className={`flex w-full items-center gap-3 rounded-md px-2.5 py-2 text-left text-sm transition-colors ${
                        i === active ? "bg-accent" : "hover:bg-accent/60"
                      }`}
                    >
                      <g.icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                      <span className="num shrink-0 font-medium text-foreground">{it.label}</span>
                      <span className="min-w-0 truncate text-xs text-muted-foreground">
                        {it.sub}
                      </span>
                    </button>
                  );
                })}
              </div>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
