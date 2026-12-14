import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

function fail(error: { message: string } | null, fallback: string): never {
  console.error(fallback, error);
  throw new Error(error?.message || fallback);
}
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const n = (v: unknown) => Number(v ?? 0);

export type PayableRow = {
  courier_id: string;
  code: string;
  name: string;
  return_fee: number;
  delivered_count: number;
  cod_collected: number;
  delivery_fees: number;
  return_count: number;
  return_fees: number;
  missing_count: number;
  deductions: number;
  net_payable: number;
  settled_outstanding: number;
  open_settlements: number;
};

export const getPayables = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase.rpc("courier_payables");
    if (error) fail(error, "Unable to load courier balances");
    return (data ?? []).map((r: any) => ({
      ...r,
      return_fee: n(r.return_fee),
      delivered_count: n(r.delivered_count),
      cod_collected: n(r.cod_collected),
      delivery_fees: n(r.delivery_fees),
      return_count: n(r.return_count),
      return_fees: n(r.return_fees),
      missing_count: n(r.missing_count),
      deductions: n(r.deductions),
      net_payable: n(r.net_payable),
      settled_outstanding: n(r.settled_outstanding),
      open_settlements: n(r.open_settlements),
    })) as PayableRow[];
  });

export const listSettlements = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z.object({ courier: z.string().uuid().optional() }).parse(d ?? {}),
  )
  .handler(async ({ data, context }) => {
    let q = context.supabase
      .from("courier_settlements")
      .select("*, couriers(name, code)")
      .order("created_at", { ascending: false })
      .limit(200);
    if (data.courier) q = q.eq("courier_id", data.courier);
    const { data: rows, error } = await q;
    if (error) fail(error, "Unable to load settlements");
    return rows ?? [];
  });

export const getSettlement = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const sb = context.supabase;
    const [s, parcels, payments] = await Promise.all([
      sb.from("courier_settlements").select("*, couriers(name, code, return_fee)").eq("id", data.id).maybeSingle(),
      sb
        .from("parcels")
        .select("id, parcel_no, tracking_number, status, cod_amount, courier_charges, delivered_at, return_received_at, orders(customer_name, city)")
        .eq("settlement_id", data.id)
        .order("parcel_no"),
      sb.from("settlement_payments").select("*").eq("settlement_id", data.id).order("created_at"),
    ]);
    if (s.error) fail(s.error, "Unable to load settlement");
    if (!s.data) return null;
    return { settlement: s.data, parcels: parcels.data ?? [], payments: payments.data ?? [] };
  });

export const createSettlement = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        courier: z.string().uuid(),
        to: dateStr,
        adjustment: z.number().min(-10_000_000).max(10_000_000).default(0),
        notes: z.string().max(500).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { data: id, error } = await context.supabase.rpc("create_settlement", {
      _courier: data.courier,
      _to: data.to,
      _adjustment: data.adjustment,
      ...(data.notes ? { _notes: data.notes } : {}),
    });
    if (error) fail(error, "Unable to create settlement");
    return { id: id as string };
  });

export const recordPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        id: z.string().uuid(),
        amount: z.number().positive().max(100_000_000),
        date: dateStr,
        method: z.string().max(50).optional(),
        reference: z.string().max(100).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("record_settlement_payment", {
      _settlement: data.id,
      _amount: data.amount,
      _date: data.date,
      ...(data.method ? { _method: data.method } : {}),
      ...(data.reference ? { _reference: data.reference } : {}),
    });
    if (error) fail(error, "Unable to record payment");
    return { ok: true };
  });

export const disputeSettlement = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z.object({ id: z.string().uuid(), note: z.string().min(3).max(500) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("set_settlement_disputed", {
      _settlement: data.id,
      _note: data.note,
    });
    if (error) fail(error, "Unable to mark dispute");
    return { ok: true };
  });

export const setReturnFee = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z.object({ id: z.string().uuid(), fee: z.number().min(0).max(100_000) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("set_return_fee", { _courier: data.id, _fee: data.fee });
    if (error) fail(error, "Unable to update return fee");
    return { ok: true };
  });

export const cancelSettlement = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("cancel_settlement", { _settlement: data.id });
    if (error) fail(error, "Unable to cancel settlement");
    return { ok: true };
  });
