import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { csvCell } from "./format";
import { PARCEL_STATUSES, type ParcelStatus, type PaymentStatus, type AppRole } from "./status";

function clean<T extends Record<string, unknown>>(o: T) {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as {
    [K in keyof T]: Exclude<T[K], undefined>;
  };
}

function fail(error: { message: string } | null, fallback: string): never {
  console.error(fallback, error);
  throw new Error(error?.message || fallback);
}

/* ---------------- Session ---------------- */
export const getMe = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const [{ data: profile }, { data: roles }] = await Promise.all([
      supabase.from("profiles").select("id, full_name, email, org_id, organizations(name)").eq("id", userId).maybeSingle(),
      supabase.from("user_roles").select("role").eq("user_id", userId),
    ]);
    const roleList = (roles ?? []).map((r) => r.role as AppRole);
    const canWrite = roleList.some((r) =>
      ["super_admin", "operations_manager", "warehouse_staff"].includes(r),
    );
    return {
      id: userId,
      name: profile?.full_name ?? profile?.email ?? "User",
      email: profile?.email ?? "",
      orgId: profile?.org_id ?? null,
      orgName: (profile?.organizations as { name: string } | null)?.name ?? null,
      roles: roleList,
      canWrite,
      canFinance: roleList.some((r) =>
        ["super_admin", "operations_manager", "accounts_staff"].includes(r),
      ),
    };
  });

/* ---------------- Dashboard ---------------- */
export type DashboardSummary = {
  total_orders: number;
  total_parcels: number;
  pending: number;
  dispatched: number;
  in_flight: number;
  in_transit: number;
  delivered: number;
  failed: number;
  returned_reported: number;
  returns_pending: number;
  returns_received: number;
  returns_missing: number;
  cancelled: number;
  cod_delivered: number;
  cod_in_flight: number;
  courier_charges_total: number;
  courier_charges_outstanding: number;
  overdue: number;
  active_couriers: number;
  open_batches: number;
};

export const getDashboard = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase } = context;
    const [summary, trends, perf] = await Promise.all([
      supabase.rpc("dashboard_summary"),
      supabase.rpc("parcel_trends", { _days: 21 }),
      supabase.rpc("courier_performance", {}),
    ]);

    let summaryData: DashboardSummary;
    if (summary.error) {
      console.warn("dashboard_summary RPC error, executing fallback query:", summary.error.message);
      const [
        { count: totalOrders },
        { count: totalParcels },
        { data: parcels },
        { count: activeCouriers },
        { count: openBatches },
      ] = await Promise.all([
        supabase.from("orders").select("*", { count: "exact", head: true }),
        supabase.from("parcels").select("*", { count: "exact", head: true }),
        supabase
          .from("parcels")
          .select("status, dispatched_at, cod_amount, courier_charges, payment_status, expected_delivery_date"),
        supabase.from("couriers").select("*", { count: "exact", head: true }).eq("status", "active"),
        supabase.from("dispatch_batches").select("*", { count: "exact", head: true }).eq("status", "open"),
      ]);
      const rows = parcels ?? [];
      const todayStr = new Date().toISOString().split("T")[0]!;
      summaryData = {
        total_orders: totalOrders ?? 0,
        total_parcels: totalParcels ?? 0,
        pending: rows.filter((r) => ["pending", "ready_for_dispatch"].includes(r.status)).length,
        dispatched: rows.filter((r) => r.dispatched_at != null).length,
        in_flight: rows.filter((r) => ["dispatched", "in_transit", "out_for_delivery"].includes(r.status)).length,
        in_transit: rows.filter((r) => r.status === "in_transit").length,
        delivered: rows.filter((r) => r.status === "delivered").length,
        failed: rows.filter((r) => r.status === "delivery_failed").length,
        returned_reported: rows.filter((r) =>
          ["returned", "return_in_transit", "return_received", "return_missing"].includes(r.status),
        ).length,
        returns_pending: rows.filter((r) => ["returned", "return_in_transit"].includes(r.status)).length,
        returns_received: rows.filter((r) => r.status === "return_received").length,
        returns_missing: rows.filter((r) => r.status === "return_missing").length,
        cancelled: rows.filter((r) => r.status === "cancelled").length,
        cod_delivered: rows
          .filter((r) => r.status === "delivered")
          .reduce((s, r) => s + Number(r.cod_amount || 0), 0),
        cod_in_flight: rows
          .filter((r) => ["dispatched", "in_transit", "out_for_delivery"].includes(r.status))
          .reduce((s, r) => s + Number(r.cod_amount || 0), 0),
        courier_charges_total: rows
          .filter((r) => r.dispatched_at != null)
          .reduce((s, r) => s + Number(r.courier_charges || 0), 0),
        courier_charges_outstanding: rows
          .filter(
            (r) =>
              r.dispatched_at != null && ["unpaid", "partially_paid"].includes(r.payment_status),
          )
          .reduce((s, r) => s + Number(r.courier_charges || 0), 0),
        overdue: rows.filter(
          (r) =>
            ["dispatched", "in_transit", "out_for_delivery"].includes(r.status) &&
            r.expected_delivery_date != null &&
            r.expected_delivery_date < todayStr,
        ).length,
        active_couriers: activeCouriers ?? 0,
        open_batches: openBatches ?? 0,
      };
    } else {
      summaryData = summary.data as unknown as DashboardSummary;
    }

    let trendsData = (trends.data ?? []).map((t: any) => ({
      day: t.day,
      dispatched: Number(t.dispatched),
      delivered: Number(t.delivered),
      returned: Number(t.returned),
    }));
    if (trends.error) {
      console.warn("parcel_trends RPC error:", trends.error.message);
      trendsData = [];
    }

    let couriersData = (perf.data ?? []).map((c: any) => ({
      ...c,
      total: Number(c.total),
      delivered: Number(c.delivered),
      in_flight: Number(c.in_flight),
      failed: Number(c.failed),
      returned: Number(c.returned),
      returns_received: Number(c.returns_received),
      returns_missing: Number(c.returns_missing),
      avg_delivery_days: c.avg_delivery_days == null ? null : Number(c.avg_delivery_days),
      charges: Number(c.charges),
      outstanding: Number(c.outstanding),
      cod_delivered: Number(c.cod_delivered),
    }));
    if (perf.error) {
      console.warn("courier_performance RPC error:", perf.error.message);
      couriersData = [];
    }

    return {
      summary: summaryData,
      trends: trendsData,
      couriers: couriersData,
    };
  });

/* ---------------- Parcels ---------------- */
const parcelStatusEnum = z.enum(PARCEL_STATUSES as [ParcelStatus, ...ParcelStatus[]]);
const paymentEnum = z.enum(["unpaid", "partially_paid", "paid", "disputed"]);

export const parcelFilterSchema = z.object({
  q: z.string().max(100).optional(),
  status: z.array(parcelStatusEnum).optional(),
  courier: z.string().uuid().optional(),
  payment: z.array(paymentEnum).optional(),
  from: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  to: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  batch: z.string().uuid().optional(),
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(5).max(100).default(25),
});
export type ParcelFilters = z.infer<typeof parcelFilterSchema>;

export type ParcelRow = {
  id: string;
  parcel_no: string;
  order_no: string;
  customer_name: string;
  customer_phone: string | null;
  city: string | null;
  courier_name: string | null;
  courier_code: string | null;
  batch_no: string | null;
  tracking_number: string | null;
  cod_amount: number;
  courier_charges: number;
  item_count: number;
  weight_kg: number;
  status: ParcelStatus;
  payment_status: PaymentStatus;
  dispatched_at: string | null;
  expected_delivery_date: string | null;
  delivered_at: string | null;
  returned_at: string | null;
  return_received_at: string | null;
  created_at: string;
};

export const listParcels = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => parcelFilterSchema.parse(d ?? {}))
  .handler(async ({ data, context }) => {
    const { data: res, error } = await context.supabase.rpc(
      "search_parcels",
      clean({
        _q: data.q?.trim() || undefined,
        _statuses: data.status?.length ? data.status : undefined,
        _courier: data.courier,
        _payment: data.payment?.length ? data.payment : undefined,
        _from: data.from,
        _to: data.to,
        _batch: data.batch,
        _limit: data.pageSize,
        _offset: (data.page - 1) * data.pageSize,
      }),
    );
    if (error || !res) fail(error, "Unable to load parcels");
    const out = res as unknown as { total: number; rows: ParcelRow[] };
    return { total: Number(out.total), rows: out.rows ?? [] };
  });

export const getParcel = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const { data: parcel, error } = await supabase
      .from("parcels")
      .select(
        "*, orders(order_no, customer_name, customer_phone, customer_address, city, total_amount, created_at), couriers(id, name, code, phone), dispatch_batches(id, batch_no, dispatch_date)",
      )
      .eq("id", data.id)
      .maybeSingle();
    if (error) fail(error, "Unable to load parcel");
    if (!parcel) return null;
    const { data: history, error: hErr } = await supabase
      .from("parcel_status_history")
      .select("id, from_status, to_status, changed_by_name, note, created_at")
      .eq("parcel_id", data.id)
      .order("created_at", { ascending: true });
    if (hErr) fail(hErr, "Unable to load parcel history");
    return { parcel, history: history ?? [] };
  });

export const changeParcelStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({ id: z.string().uuid(), to: parcelStatusEnum, note: z.string().max(500).optional() })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc(
      "change_parcel_status",
      clean({
        _parcel: data.id,
        _to: data.to,
        _note: data.note,
      }),
    );
    if (error) fail(error, "Unable to update the parcel status");
    return { ok: true };
  });

/* ---------------- Couriers ---------------- */
export const listCouriers = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const [{ data: couriers, error }, perf] = await Promise.all([
      context.supabase.from("couriers").select("*").order("name"),
      context.supabase.rpc("courier_performance", {}),
    ]);
    if (error) fail(error, "Unable to load couriers");
    if (perf.error) {
      console.warn("courier_performance RPC error in listCouriers:", perf.error.message);
    }
    const stats = new Map((perf.data ?? []).map((p: any) => [p.courier_id, p]));
    return (couriers ?? []).map((c: any) => {
      const s = stats.get(c.id);
      return {
        ...c,
        stats: {
          total: Number(s?.total ?? 0),
          delivered: Number(s?.delivered ?? 0),
          in_flight: Number(s?.in_flight ?? 0),
          failed: Number(s?.failed ?? 0),
          returned: Number(s?.returned ?? 0),
          returns_missing: Number(s?.returns_missing ?? 0),
          avg_delivery_days: s?.avg_delivery_days == null ? null : Number(s.avg_delivery_days),
          charges: Number(s?.charges ?? 0),
          outstanding: Number(s?.outstanding ?? 0),
        },
      };
    });
  });

const courierSchema = z.object({
  id: z.string().uuid().optional(),
  code: z
    .string()
    .trim()
    .min(2)
    .max(8)
    .transform((s) => s.toUpperCase()),
  name: z.string().trim().min(2).max(120),
  contact_person: z.string().trim().max(120).optional().nullable(),
  phone: z.string().trim().max(40).optional().nullable(),
  email: z.string().trim().email().max(160).optional().nullable().or(z.literal("")),
  address: z.string().trim().max(300).optional().nullable(),
  payment_terms: z.string().trim().max(60).optional().nullable(),
  notes: z.string().trim().max(1000).optional().nullable(),
});

export const saveCourier = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => courierSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { id, ...rest } = data;
    const payload = {
      code: rest.code,
      name: rest.name,
      contact_person: rest.contact_person ?? null,
      phone: rest.phone ?? null,
      email: rest.email || null,
      address: rest.address ?? null,
      payment_terms: rest.payment_terms ?? null,
      notes: rest.notes ?? null,
    };
    const q = id
      ? context.supabase.from("couriers").update(payload).eq("id", id).select("id").single()
      : context.supabase.from("couriers").insert(payload).select("id").single();
    const { data: row, error } = await q;
    if (error) {
      if (error.code === "23505")
        throw new Error(`A courier with code ${payload.code} already exists.`);
      if (error.code === "42501") throw new Error("You do not have permission to manage couriers.");
      fail(error, "Unable to save courier");
    }
    return { id: row.id };
  });

export const setCourierStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z.object({ id: z.string().uuid(), status: z.enum(["active", "inactive"]) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { data: rows, error } = await context.supabase
      .from("couriers")
      .update({ status: data.status })
      .eq("id", data.id)
      .select("id");
    if (error) fail(error, "Unable to update courier");
    if (!rows?.length) throw new Error("You do not have permission to change this courier.");
    return { ok: true };
  });

/* ---------------- Dispatches ---------------- */
export type BatchRow = {
  id: string;
  batch_no: string;
  dispatch_date: string;
  status: string;
  notes: string | null;
  courier_name: string;
  courier_code: string;
  parcel_count: number;
  cod_total: number;
  weight_total: number;
  charges_total: number;
  delivered: number;
  pending: number;
  returned: number;
};

export const listDispatches = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        courier: z.string().uuid().optional(),
        page: z.number().int().min(1).default(1),
        pageSize: z.number().int().min(5).max(100).default(25),
      })
      .parse(d ?? {}),
  )
  .handler(async ({ data, context }) => {
    const { data: res, error } = await context.supabase.rpc(
      "dispatch_batch_list",
      clean({
        _courier: data.courier,
        _limit: data.pageSize,
        _offset: (data.page - 1) * data.pageSize,
      }),
    );
    if (error) fail(error, "Unable to load dispatches");
    const out = res as unknown as { total: number; rows: BatchRow[] };
    return { total: Number(out.total), rows: out.rows ?? [] };
  });

export const getDispatch = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: batch, error } = await context.supabase
      .from("dispatch_batches")
      .select("*, couriers(id, name, code)")
      .eq("id", data.id)
      .maybeSingle();
    if (error) fail(error, "Unable to load dispatch");
    return batch;
  });

export const listReadyParcels = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("parcels")
      .select(
        "id, parcel_no, cod_amount, weight_kg, courier_charges, status, orders(order_no, customer_name, city)",
      )
      .in("status", ["pending", "ready_for_dispatch"])
      .order("created_at", { ascending: true })
      .limit(200);
    if (error) fail(error, "Unable to load parcels ready for dispatch");
    return data ?? [];
  });

export const createDispatch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        courier: z.string().uuid(),
        parcels: z.array(z.string().uuid()).min(1).max(500),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        notes: z.string().max(500).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { data: id, error } = await context.supabase.rpc(
      "create_dispatch_batch",
      clean({
        _courier: data.courier,
        _parcels: data.parcels,
        _date: data.date,
        _notes: data.notes,
      }),
    );
    if (error) fail(error, "Unable to create the dispatch batch");
    return { id: id as string };
  });

/* ---------------- Global search ---------------- */
export type SearchResults = {
  parcels: {
    id: string;
    parcel_no: string;
    status: ParcelStatus;
    customer_name: string;
    tracking_number: string | null;
  }[];
  orders: {
    id: string;
    order_no: string;
    customer_name: string;
    city: string | null;
    parcel_id: string | null;
  }[];
  batches: { id: string; batch_no: string; dispatch_date: string; courier_name: string }[];
  couriers: { id: string; code: string; name: string; status: string }[];
};

export const globalSearch = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ q: z.string().trim().min(2).max(80) }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: res, error } = await context.supabase.rpc("global_search", { _q: data.q });
    if (error) fail(error, "Search failed");
    return res as unknown as SearchResults;
  });

/* ---------------- Parcel create / edit ---------------- */
const parcelInput = z.object({
  customer_name: z.string().trim().min(2).max(120),
  phone: z.string().trim().max(40).optional(),
  address: z.string().trim().max(300).optional(),
  city: z.string().trim().max(80).optional(),
  total: z.number().min(0).max(100_000_000),
  cod: z.number().min(0).max(100_000_000),
  items: z.number().int().min(1).max(1000),
  weight: z.number().min(0.01).max(1000),
  notes: z.string().trim().max(500).optional(),
});

export const createParcel = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => parcelInput.parse(d))
  .handler(async ({ data, context }) => {
    const { data: id, error } = await context.supabase.rpc(
      "create_order_with_parcel",
      clean({
        _customer_name: data.customer_name,
        _phone: data.phone,
        _address: data.address,
        _city: data.city,
        _total: data.total,
        _cod: data.cod,
        _items: data.items,
        _weight: data.weight,
        _notes: data.notes,
      }),
    );
    if (error) fail(error, "Unable to create the parcel");
    return { id: id as string };
  });

export const updateParcel = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => parcelInput.omit({ total: true }).extend({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc(
      "update_parcel_details",
      clean({
        _parcel: data.id,
        _customer_name: data.customer_name,
        _phone: data.phone,
        _address: data.address,
        _city: data.city,
        _cod: data.cod,
        _items: data.items,
        _weight: data.weight,
        _notes: data.notes,
      }),
    );
    if (error) fail(error, "Unable to update the parcel");
    return { ok: true };
  });

/* ---------------- Batch close ---------------- */
export const closeDispatch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("close_dispatch_batch", { _batch: data.id });
    if (error) fail(error, "Unable to close the dispatch");
    return { ok: true };
  });

/* ---------------- Users & roles ---------------- */
export const listUsers = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const [p, r] = await Promise.all([
      context.supabase.from("profiles").select("id, full_name, email, created_at").order("created_at"),
      context.supabase.from("user_roles").select("user_id, role"),
    ]);
    if (p.error) fail(p.error, "Unable to load users");
    const roles = new Map((r.data ?? []).map((x) => [x.user_id, x.role as AppRole]));
    return (p.data ?? []).map((u) => ({ ...u, role: roles.get(u.id) ?? ("viewer" as AppRole) }));
  });

export const setUserRole = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        id: z.string().uuid(),
        role: z.enum(["super_admin", "operations_manager", "warehouse_staff", "accounts_staff", "viewer"]),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("set_user_role", { _user: data.id, _role: data.role });
    if (error) fail(error, "Unable to change the role");
    return { ok: true };
  });

/* ---------------- CSV export ---------------- */

export const exportParcelsCsv = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => parcelFilterSchema.omit({ page: true, pageSize: true }).parse(d ?? {}))
  .handler(async ({ data, context }) => {
    const { data: res, error } = await context.supabase.rpc(
      "search_parcels",
      clean({
        _q: data.q?.trim() || undefined,
        _statuses: data.status?.length ? data.status : undefined,
        _courier: data.courier,
        _payment: data.payment?.length ? data.payment : undefined,
        _from: data.from,
        _to: data.to,
        _batch: data.batch,
        _limit: 5000,
        _offset: 0,
      }),
    );
    if (error) fail(error, "Unable to export parcels");
    const rows = ((res as unknown as { rows: ParcelRow[] })?.rows ?? []) as ParcelRow[];
    const cols: (keyof ParcelRow)[] = [
      "parcel_no", "order_no", "customer_name", "customer_phone", "city", "courier_name",
      "batch_no", "tracking_number", "cod_amount", "courier_charges", "status", "payment_status",
      "dispatched_at", "delivered_at", "returned_at", "created_at",
    ];
    return [cols.join(","), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(","))].join("\n");
  });

/* ---------------- Complaints ---------------- */
const COMPLAINT_CATEGORIES = ["damaged", "lost", "delayed", "wrong_item", "payment", "other"] as const;

export const listComplaints = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z.object({ status: z.enum(["open", "resolved"]).optional(), parcel: z.string().uuid().optional() }).parse(d ?? {}),
  )
  .handler(async ({ data, context }) => {
    let q = context.supabase
      .from("complaints")
      .select("*, parcels(id, parcel_no, orders(customer_name))")
      .order("created_at", { ascending: false })
      .limit(200);
    if (data.status) q = q.eq("status", data.status);
    if (data.parcel) q = q.eq("parcel_id", data.parcel);
    const { data: rows, error } = await q;
    if (error) fail(error, "Unable to load complaints");
    return rows ?? [];
  });

export const raiseComplaint = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        parcel: z.string().uuid(),
        category: z.enum(COMPLAINT_CATEGORIES),
        description: z.string().trim().min(3).max(1000),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("raise_complaint", {
      _parcel: data.parcel,
      _category: data.category,
      _description: data.description,
    });
    if (error) fail(error, "Unable to raise the complaint");
    return { ok: true };
  });

export const resolveComplaint = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z.object({ id: z.string().uuid(), resolution: z.string().trim().min(3).max(1000) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("resolve_complaint", { _id: data.id, _resolution: data.resolution });
    if (error) fail(error, "Unable to resolve the complaint");
    return { ok: true };
  });

export const setTracking = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: z.string().uuid(), tracking: z.string().trim().min(3).max(60) }).parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("set_tracking_number", { _parcel: data.id, _tracking: data.tracking });
    if (error) fail(error, "Unable to update tracking number");
    return { ok: true };
  });

/* ---------------- Reports ---------------- */
export const getCourierReport = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      })
      .parse(d ?? {}),
  )
  .handler(async ({ data, context }) => {
    const { data: rows, error } = await context.supabase.rpc("courier_performance", clean({ _from: data.from, _to: data.to }));
    if (error) fail(error, "Unable to load the report");
    return (rows ?? []).map((c: any) => ({
      code: c.code as string,
      name: c.name as string,
      total: Number(c.total),
      delivered: Number(c.delivered),
      failed: Number(c.failed),
      returned: Number(c.returned),
      returns_missing: Number(c.returns_missing),
      avg_delivery_days: c.avg_delivery_days == null ? null : Number(c.avg_delivery_days),
      charges: Number(c.charges),
      outstanding: Number(c.outstanding),
      cod_delivered: Number(c.cod_delivered),
    }));
  });

/* ---------------- Organizations ---------------- */
export const createOrganization = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ name: z.string().trim().min(2).max(120) }).parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("create_organization", { _name: data.name });
    if (error) fail(error, "Unable to create the organization");
    return { ok: true };
  });

const roleEnum = z.enum(["super_admin", "operations_manager", "warehouse_staff", "accounts_staff", "viewer"]);

export const addMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ email: z.string().trim().email().max(160), role: roleEnum }).parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("add_org_member", { _email: data.email, _role: data.role });
    if (error) fail(error, "Unable to add the member");
    return { ok: true };
  });

export const removeMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("remove_org_member", { _user: data.id });
    if (error) fail(error, "Unable to remove the member");
    return { ok: true };
  });

export const listAudit = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("audit_log")
      .select("id, at, actor_name, action, entity, entity_id, before, after")
      .order("at", { ascending: false })
      .limit(200);
    if (error) fail(error, "Unable to load the audit log");
    return data ?? [];
  });
