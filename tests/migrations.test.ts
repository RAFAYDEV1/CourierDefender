import { expect, test } from "vitest";
import { freshDb } from "./db";

test("all migrations apply cleanly on an empty database", async () => {
  const db = await freshDb();
  const r = await db.query<{ n: number }>("select count(*)::int n from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='public'");
  expect(r.rows[0]!.n).toBeGreaterThan(20);
}, 120_000);

test("combined setup file (with demo seed) applies and backfills a default organization", async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  const { readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const db = new PGlite();
  await db.exec(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin;
    create schema auth;
    create table auth.users (id uuid primary key default gen_random_uuid(), email text unique, raw_user_meta_data jsonb default '{}'::jsonb);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  `);
  await db.exec(readFileSync(join(__dirname, "..", "drizzle", "new_project_setup.sql"), "utf8"));
  const r = await db.query<{ orgs: number; couriers: number; orphans: number }>(
    "select (select count(*) from public.organizations)::int orgs, (select count(*) from public.couriers)::int couriers, (select count(*) from public.parcels where org_id is null)::int orphans",
  );
  expect(r.rows[0]!.orgs).toBe(1);
  expect(r.rows[0]!.couriers).toBeGreaterThan(0);
  expect(r.rows[0]!.orphans).toBe(0);
}, 120_000);
