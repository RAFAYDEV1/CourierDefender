import { AnimatePresence, motion } from "motion/react";
import { cn } from "@/lib/utils";
import {
  PARCEL_STATUS_META,
  PAYMENT_STATUS_META,
  toneClasses,
  type ParcelStatus,
  type PaymentStatus,
  type Tone,
} from "@/lib/status";

export function ToneBadge({
  tone,
  glyph,
  children,
  className,
}: {
  tone: Tone;
  glyph?: string | undefined;
  children: React.ReactNode;
  className?: string | undefined;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-sm border px-1.5 py-0.5 text-[11.5px] font-medium leading-4",
        toneClasses[tone],
        className,
      )}
    >
      {glyph && (
        <span aria-hidden className="num text-[10px] font-semibold">
          {glyph}
        </span>
      )}
      {children}
    </span>
  );
}

export function StatusBadge({
  status,
  className,
}: {
  status: ParcelStatus;
  className?: string | undefined;
}) {
  const meta = PARCEL_STATUS_META[status];
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.span
        key={status}
        initial={{ opacity: 0, y: 3 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -3 }}
        transition={{ duration: 0.16 }}
        className="inline-flex"
      >
        <ToneBadge tone={meta.tone} glyph={meta.glyph} className={className}>
          {meta.label}
        </ToneBadge>
      </motion.span>
    </AnimatePresence>
  );
}

export function PaymentBadge({ status }: { status: PaymentStatus }) {
  const meta = PAYMENT_STATUS_META[status];
  return (
    <ToneBadge tone={meta.tone} glyph={meta.glyph}>
      {meta.label}
    </ToneBadge>
  );
}
