# Parcelo

**Know where every parcel is, and every rupee a courier owes you.**

Parcelo is a back-office platform for businesses that ship cash-on-delivery (COD) orders through Pakistani couriers such as TCS, Leopards, PostEx, Trax and M&P. It replaces the spreadsheets, WhatsApp threads and courier portals that most COD merchants use to run dispatch, returns and courier payments.

## The problem

Selling on COD means you ship first and get paid later, and the money passes through someone else's hands:

- **Parcels disappear into several courier portals.** Nobody has one view of what is in transit, late, failed or returned.
- **Returns go missing.** A returned parcel that never arrives back is lost stock and, often, lost COD money that nobody claims.
- **Courier settlements are a monthly argument.** Couriers send a statement; you rebuild the numbers by hand from COD collected, delivery fees, return fees and missing parcels.
- **Staff can see and change too much.** A spreadsheet has no roles, no history and no record of who changed a fee.

## What Parcelo does

| Area | What you get |
|---|---|
| **Parcels and tracking** | One searchable list of every parcel with status, tracking number, courier and payment state; create and edit parcels, full status history, CSV export |
| **Dispatch** | Group parcels into courier batches, print a manifest, close the batch when done |
| **Lifecycle control** | Parcels can only move through valid steps (for example, delivered, then returned); skipped or invalid steps are rejected |
| **Returns and reconciliation** | See what was returned, what was received back, and what is missing |
| **Courier payments** | Per courier: COD collected, minus delivery and return fees, plus deductions for missing returns. Create settlements, record payments, flag disputes, cancel unpaid ones |
| **Complaints** | Raise issues against a parcel (damaged, lost, delayed, wrong item, payment) and resolve them with a note |
| **Reports** | Courier performance: delivery rate, failures, returns, average delivery days, charges and outstanding balances |
| **Dashboard** | Today's picture: in flight, delivered, failed, returns pending, COD outstanding, overdue |
| **Teams and roles** | Super admin, operations manager, warehouse staff, accounts staff and read-only viewer, each with different permissions |
| **Audit log** | An append-only record of who changed couriers, dispatches, settlements, payments, complaints and roles |

## Built to be a product, not a script

- **Multi-tenant.** Every business has its own organization. Data is separated at the database level, so one company can never read or change another's records. A test suite checks this, including attempts to act on another company's data.
- **Money is guarded.** Courier fees and settlements are restricted to finance roles on the server, not just hidden in the interface.
- **Secure by default.** New sign-ups see nothing until they create an organization or are added by an admin. Database functions refuse anonymous callers.
- **Tested.** `npm test` runs every migration in an in-memory Postgres and checks isolation, roles, the parcel lifecycle, finance rules, plan limits and the audit log. CI runs it on every push.

## Who it is for

Mid-size COD merchants with an operations team: businesses shipping a few hundred to several thousand parcels a month through more than one courier, where reconciling courier payments is the part that hurts.

## How it compares

Existing Pakistani tools are mostly Shopify and WooCommerce plugins that **book parcels** with couriers. Parcelo focuses on what happens **after** the booking: tracking across couriers, returns, and getting courier settlements right. It does not yet book parcels through courier APIs; see the roadmap.

## Status and roadmap

Working today: everything in the table above, multi-tenancy, audit log, tests and CI.

Planned (see [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) for design and estimates):

1. Bulk order import by CSV, then Shopify and WooCommerce
2. Labels and load sheets with barcodes
3. Rate cards and automatic courier charges; weight-dispute tracking
4. Courier statement upload and line-by-line matching
5. Courier API booking and automatic tracking updates (PostEx and Trax first)
6. Customer tracking page, WhatsApp/SMS notifications, COD confirmation, fraud scoring
7. Failed-delivery workflow, alerts, scheduled reports, mobile barcode scanning

Not yet built: courier API integration, notifications, billing (organizations have a plan and parcel limit that are set by an admin).

## Tech

TanStack Start (React 19, SSR), Vite, Tailwind, Supabase (Postgres, Auth, row-level security), deployed on Vercel.

## Run it

```sh
npm i
npm run dev
```

Set `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` and the `VITE_SUPABASE_*` twins in `.env`.

**Database:** run `drizzle/new_project_setup.sql` (all migrations, 0000-0011, in order) in the Supabase SQL editor of a fresh project. Later migrations live in `drizzle/migrations/`. Dev-only test users: `drizzle/seed/test_users.sql` (git-ignored).

**Tests:** `npm test` (no database needed).

More detail: [PROJECT_SUMMARY.md](PROJECT_SUMMARY.md) (architecture, migrations, security status) and [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md).
