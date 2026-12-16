# Implementation plan: closing the competitor gaps

Gap numbers match the earlier gap list. Effort is a rough estimate for one developer, in working days, and will move once courier API docs are in hand.

## Order of work (and why)
1. **Foundation first** (multi-tenancy, tests, audit log). Multi-tenancy touches every table and policy; doing it after the integrations means redoing them.
2. **Integrations** (couriers, store import, labels). This is the biggest competitive gap.
3. **Money features** (rates, weight disputes, statement matching), which build on live courier data.
4. **Customer-facing** (notifications, tracking page, COD confirmation, fraud, failed deliveries).
5. **Reports and mobile**.

```
Phase 0 Foundation ──► Phase 1 Integrations ──► Phase 2 Money
        │                       └──────────────► Phase 3 Customer
        └──────────────────────────────────────► Phase 4 Reports/Mobile
```

---

## Phase 0: Foundation (~15 days)

### 12. Multi-tenant support (~8 d)
- **Data model:** add `organizations` and `memberships (org_id, user_id, role)`. Add `org_id` to every business table (couriers, orders, parcels, batches, history, settlements, payments, complaints). Move roles from the global `user_roles` to per-org memberships.
- **Security:** rewrite every RLS policy and database function to filter on the caller's org. Helper `current_org_ids()`; roles checked per org (`has_role(org, role)`).
- **Numbering:** make order, parcel, batch and settlement numbers per-org (per-org counters, not global sequences).
- **Migration of existing data:** create one default org, backfill `org_id`, convert current `user_roles` into memberships.
- **App:** org switcher (if a user belongs to several), org-scoped signup/invite flow replacing "sign up then wait for a role", invite by email.
- **Billing (decide early):** Stripe is not available for Pakistani businesses. Options: local gateway, bank-transfer invoicing, or sell via manual plans first. Start with manual plans and a `plan` + `parcel_limit` column.
- **Risk:** the highest-risk change in the plan; needs a two-org isolation test for every table and function.

### 15. Tests, audit log, monitoring (~7 d)
- **Tests:** Vitest for server functions and CSV/status helpers; a SQL test suite (pgTAP or scripted) covering RLS isolation between orgs and role permissions; one Playwright smoke test (login, create parcel, dispatch, settle).
- **CI:** GitHub Actions running typecheck, build, tests on every push.
- **Audit log:** `audit_log (org_id, actor, action, entity, entity_id, before, after, at)` written by triggers on money and role tables; viewer page for admins.
- **Monitoring:** error reporting (Sentry), uptime check, structured server logs.

---

## Phase 1: Integrations (~30 days)

### 1 + 2. Courier API booking and tracking sync (~18 d)
- **Adapter interface** (one file per courier): `book(parcel) → {trackingNo, label?}`, `track(trackingNo) → events[]`, `cancel(trackingNo)`. Start with PostEx and Trax (public APIs are most common), then TCS, Leopards, M&P.
- **Credentials:** per-org, per-courier API keys stored encrypted (Supabase Vault). Only server code reads them, using the service-role client, never sent to the browser.
- **Booking:** "Book with courier" action on a dispatch batch; stores the tracking number and label; failures are shown per parcel, not all-or-nothing.
- **Status sync:** scheduled job (Vercel cron or pg_cron calling a protected route; `cron-auth.ts` already exists) polls active parcels every 30-60 min; webhooks where a courier offers them (signature-verified, idempotent). Map each courier's statuses to ours in one table per adapter.
- **Safety:** synced status changes go through the same transition rules; unmapped statuses are logged, not guessed; a manual override remains.
- **Dependency:** requires a merchant account and API access with each courier. Confirm sandbox availability and rate limits first; this decides the real schedule.

### 3. Store order import (~8 d)
- **Shopify:** custom app OAuth, `orders/create` webhook plus a backfill pull; map to order + parcel (COD flag from payment gateway).
- **WooCommerce:** REST API keys and webhook.
- **Fallback for everyone:** CSV import with column mapping and a dry-run preview.
- **Rules:** dedupe on external order id; store the source and external id; failed rows go to a review list.

### 4. Labels and load sheets (~4 d)
- Courier label PDF when the API returns one; otherwise a generated label (barcode of tracking number, consignee, COD amount). Printable load sheet per batch (extends the current manifest) with barcodes.

---

## Phase 2: Money (~18 days)

### 9. Rate cards and automatic charges (~6 d)
- `rate_cards` per courier: weight slabs × zone/city, COD fee (flat or %), fuel surcharge, return fee. Charges computed when a parcel is dispatched, stored on the parcel, with the rate-card version used.
- Admin UI to edit cards with effective dates; recalculation never touches settled parcels.

### 10. Weight-discrepancy disputes (~5 d)
- Record courier-reported weight vs ours; flag when the difference exceeds a threshold; dispute workflow (open, evidence note, resolved with adjustment) feeding the settlement as a line item. Builds on the existing dispute status.

### 11. Courier statement reconciliation (~7 d)
- Upload the courier's statement (CSV/XLSX per courier format); match by tracking number; show matched / amount-mismatch / missing-on-our-side / missing-on-theirs; accept or dispute each line; accepted differences become settlement adjustments.

---

## Phase 3: Customer-facing (~22 days)

### 5 + 7. Notifications and tracking page (~10 d)
- **Public tracking page** `/track/<token>`: unguessable token per parcel (no auth, no customer data beyond name and status), branded per org.
- **Messaging:** WhatsApp Cloud API (template messages need Meta approval) with SMS fallback; events: dispatched, out for delivery, failed, delivered. Per-org templates, opt-out handling, delivery logs.
- **Queue:** outbox table plus a worker so a provider outage never blocks parcel updates.

### 5. COD confirmation (~4 d)
- Before dispatch, send "confirm your order" with a reply/button; confirmed → ready for dispatch, declined → cancelled, no reply after N hours → flagged for staff.

### 6. COD fraud and buyer-risk scoring (~4 d)
- Rule-based score first: repeat failed/returned customers (by phone/address), high COD amount, new customer, invalid phone format. Surface a risk badge and require confirmation above a threshold. Do not auto-block.

### 8. Failed-delivery handling (~4 d)
- Reason codes, reattempt count and limit, customer-contact step, auto-escalation to return after the limit, per-reason report.

---

## Phase 4: Reports and mobile (~10 days)

### 13. Notifications and reporting (~5 d)
- Alerts (overdue parcels, missing returns, unpaid settlements) by email; scheduled weekly report email; more reports (aging of COD, return rate by courier/city, settlement ageing) with CSV export.

### 14. Mobile and warehouse flows (~5 d)
- Mobile-friendly receiving screen with camera barcode scan (parcel or tracking number) to mark returns received, with optional proof photo (Supabase Storage, org-scoped bucket).

---

## Totals and milestones
| Milestone | Contents | Days |
|---|---|---|
| M1: sellable base | Phase 0 | ~15 |
| M2: integrated | Phase 1 | ~30 |
| M3: money complete | Phase 2 | ~18 |
| M4: customer-facing | Phase 3 | ~22 |
| M5: polish | Phase 4 | ~10 |
| **Total** | | **~95 working days** |

A minimum sellable version is M1 + the PostEx/Trax part of Phase 1 + store import: about 40 days.

## Cross-cutting rules
- Every new table gets `org_id`, RLS and an isolation test in the same change.
- Every external call is idempotent, retried with backoff, and logged.
- Secrets only in server environment or Vault, never in the client bundle or git.
- Each phase ships behind its own migration file and updates `new_project_setup.sql`.

## Decisions (defaults chosen; change any time)
1. **Couriers:** PostEx and Trax first, then Leopards, TCS, M&P. Both are used by all the competing plugins, so a merchant account is usually enough to request API access. Action now: open merchant accounts with both and request API credentials plus sandbox access; confirm their docs, rate limits and whether they offer webhooks before Phase 1 starts.
2. **Billing:** manual plans (plan name + parcel limit per org) first; add a payment gateway after the first paying customers.
3. **WhatsApp:** start with a reseller/BSP provider to avoid Meta business verification delays; keep the sender behind one interface so it can be swapped. Use SMS as fallback.
4. **Target customer:** mid-size COD merchants with an operations team, where settlement and return reconciliation is the differentiator, not the cheap-plugin segment.
