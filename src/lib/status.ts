import type { Database } from "@/integrations/supabase/types";

export type ParcelStatus = Database["public"]["Enums"]["parcel_status"];
export type PaymentStatus = Database["public"]["Enums"]["payment_status"];
export type AppRole = Database["public"]["Enums"]["app_role"];

export type Tone = "neutral" | "info" | "success" | "warning" | "danger";

/** Glyph keeps status readable without relying on colour alone. */
type StatusMeta = { label: string; tone: Tone; glyph: string; group: StatusGroup };
export type StatusGroup = "pre_dispatch" | "in_flight" | "completed" | "exception" | "return_flow";

export const PARCEL_STATUS_META: Record<ParcelStatus, StatusMeta> = {
  pending: { label: "Pending", tone: "neutral", glyph: "•", group: "pre_dispatch" },
  ready_for_dispatch: {
    label: "Ready for dispatch",
    tone: "info",
    glyph: "•",
    group: "pre_dispatch",
  },
  dispatched: { label: "Dispatched", tone: "info", glyph: "→", group: "in_flight" },
  in_transit: { label: "In transit", tone: "info", glyph: "→", group: "in_flight" },
  out_for_delivery: { label: "Out for delivery", tone: "info", glyph: "→", group: "in_flight" },
  delivered: { label: "Delivered", tone: "success", glyph: "✓", group: "completed" },
  delivery_failed: { label: "Delivery failed", tone: "danger", glyph: "!", group: "exception" },
  returned: { label: "Returned", tone: "warning", glyph: "↩", group: "return_flow" },
  return_in_transit: {
    label: "Return in transit",
    tone: "warning",
    glyph: "↩",
    group: "return_flow",
  },
  return_received: { label: "Return received", tone: "success", glyph: "✓", group: "completed" },
  return_missing: { label: "Return missing", tone: "danger", glyph: "×", group: "exception" },
  complaint_raised: { label: "Complaint raised", tone: "danger", glyph: "!", group: "exception" },
  cancelled: { label: "Cancelled", tone: "neutral", glyph: "×", group: "completed" },
};

export const PARCEL_STATUSES = Object.keys(PARCEL_STATUS_META) as ParcelStatus[];

export const PAYMENT_STATUS_META: Record<
  PaymentStatus,
  { label: string; tone: Tone; glyph: string }
> = {
  unpaid: { label: "Unpaid", tone: "danger", glyph: "×" },
  partially_paid: { label: "Partially paid", tone: "warning", glyph: "~" },
  paid: { label: "Paid", tone: "success", glyph: "✓" },
  disputed: { label: "Disputed", tone: "warning", glyph: "!" },
};

export const ROLE_META: Record<AppRole, { label: string; description: string }> = {
  super_admin: { label: "Super admin", description: "Full access to every module and setting" },
  operations_manager: {
    label: "Operations manager",
    description: "Dispatch, parcels, deliveries and returns",
  },
  warehouse_staff: {
    label: "Warehouse staff",
    description: "Receiving, dispatch handling and returns",
  },
  accounts_staff: {
    label: "Accounts staff",
    description: "Courier payments and financial reports",
  },
  viewer: { label: "Viewer", description: "Read-only access" },
};

/** Statuses a parcel can legitimately move to next. */
export const NEXT_STATUSES: Record<ParcelStatus, ParcelStatus[]> = {
  pending: ["ready_for_dispatch", "cancelled"],
  ready_for_dispatch: ["dispatched", "cancelled"],
  dispatched: ["in_transit", "delivery_failed"],
  in_transit: ["out_for_delivery", "delivery_failed"],
  out_for_delivery: ["delivered", "delivery_failed"],
  delivered: ["returned"],
  delivery_failed: ["returned", "out_for_delivery"],
  returned: ["return_in_transit", "return_missing"],
  return_in_transit: ["return_received", "return_missing"],
  return_received: [],
  return_missing: ["return_received", "complaint_raised"],
  complaint_raised: ["return_received", "return_missing"],
  cancelled: [],
};

export const toneClasses: Record<Tone, string> = {
  neutral: "bg-neutral-soft text-muted-foreground border-border",
  info: "bg-info-soft text-info border-info/25",
  success: "bg-success-soft text-success border-success/25",
  warning: "bg-warning-soft text-warning border-warning/30",
  danger: "bg-danger-soft text-danger border-danger/25",
};
