# Parcelo — courier operations

COD parcel tracking, dispatch batches, returns, courier settlements, complaints and reports.
Stack: TanStack Start, React 19, Vite, Tailwind, Supabase (Postgres + Auth + RLS).

## Run
```sh
npm i
npm run dev
```
Set `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` and the `VITE_SUPABASE_*` twins in `.env`.

## Database
Apply `drizzle/new_project_setup.sql` (all migrations, 0000-0011, in order) in the Supabase SQL editor of a fresh project.
Later migrations live in `drizzle/migrations/`. Dev-only test users: `drizzle/seed/test_users.sql` (git-ignored).

Run tests with `npm test` (no database needed).

See `PROJECT_SUMMARY.md` for known security issues.
