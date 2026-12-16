# CourierDefender ("Parcelo") — Project Summary

## What it is
A courier-operations back office for a Pakistani COD (cash-on-delivery) business.
Stack: TanStack Start (React 19, SSR) + Vite 8 + Tailwind 4 + shadcn/Radix + Supabase (Postgres, Auth, RLS).
Server logic is `createServerFn` functions calling Supabase RPCs as the signed-in user (RLS applies).

Modules: dashboard, parcels (create/edit/status/tracking/complaints, CSV export), couriers, dispatch batches (create/close),
returns, courier payments/settlements (finance roles only), complaints, reports, users & roles (super admin).
Roles: `super_admin`, `operations_manager`, `warehouse_staff` (write), `accounts_staff` (finance), `viewer` (read-only).

## Setup
- `npm i && npm run dev`; env in `.env` (`SUPABASE_*` and `VITE_SUPABASE_*`). `.env` is untracked: set the same variables on any host.
- Database: run `drizzle/new_project_setup.sql` (migrations 0000-0011) in a fresh Supabase project's SQL editor.
- Dev-only test users (one per role): `drizzle/seed/test_users.sql` (git-ignored, contains passwords).
- Organizations: each user belongs to one organization. A new sign-up sees an onboarding screen and creates their own organization (becoming its super admin), or is added by a super admin on the Users page.
- To attach yourself to the demo data created by migration 0001 instead:
  `update public.profiles set org_id = (select id from public.organizations order by created_at limit 1) where email = '<you>'; insert into public.user_roles (user_id, role) select id, 'super_admin' from public.profiles where email = '<you>';`
- Tests: `npm test` (in-memory Postgres via PGlite; applies every migration and checks org isolation, roles, lifecycle, audit log).

## Migrations
| # | Purpose |
|---|---|
| 0000-0005 | Core schema, demo data, aggregate functions, lifecycle actions, courier payments |
| 0006 | Order+parcel creation, parcel edit, batch close, role management, settlement cancel |
| 0007 | Complaints, manual tracking number edits |
| 0008 | Security hardening (roles, RLS, return-fee guard, status transitions, numbering locks) |
| 0009 | Settlements/payments/payables restricted to finance roles |
| 0010 | Multi-tenancy: organizations, org_id everywhere, restrictive RLS, org-scoped functions, onboarding, member management, plan parcel limit |
| 0011 | Append-only audit log (couriers, dispatches, settlements, payments, complaints, roles) |

## Security issues: status
| Issue | Status |
|---|---|
| Anyone signing up as the admin email became super admin | Fixed (0008): sign-ups get no role |
| Hardcoded demo credentials in the client bundle | Fixed: removed. **Rotate the old Gmail account's password, it remains in git history** |
| `0000` dropped all tables when re-run | Fixed: no drops |
| Any logged-in user could read all business data | Fixed (0008): data requires a role; read functions run as the caller |
| Later functions executable by anonymous users | Fixed (0008) |
| Return fee changeable by any writer | Fixed: finance-only RPC + trigger |
| Parcel status changes not validated server-side | Fixed (0008) |
| Batch/settlement number races | Fixed: advisory locks |
| Silent zero-balance / search-ignoring fallbacks | Fixed: errors surface |
| `.env` tracked; project ID mismatch; two lockfiles; validator mismatch | Fixed |
| Finance data visible to all staff | Fixed (0009) |

## Remaining risks / notes
- Open sign-up still creates accounts (they see nothing until assigned a role). Consider disabling sign-ups in Supabase Auth settings and inviting users instead.
- Email confirmation setting is a Supabase dashboard choice; enable it for production.
- Warehouse staff and viewers can still see COD amounts and courier charges on parcels and the dashboard.
- Rotate any credential that ever appeared in git history; history was not rewritten.
- One organization per user (no org switcher). Order and parcel numbers come from global sequences, so they are unique but not gapless per organization.
- No billing yet: organizations have a `plan` and optional `parcel_limit`, edited by SQL.

## Not built
- Automatic courier tracking sync (needs each courier's API credentials; tracking numbers are edited manually).
- Email/push notifications.
- Cron routes (the `cron-auth.ts` helper is unused).
