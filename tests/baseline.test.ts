import { beforeAll, expect, test } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { addUser, as, freshDb } from "./db";

// Org A: adminA (super_admin) + viewerA. Org B: adminB. `stranger` has signed up but has no org.
let db: PGlite;
let adminA: string, viewerA: string, adminB: string, stranger: string;
let parcelA: string, courierA: string;

const q = (user: string, sql: string, params: unknown[] = []) => as(db, user, () => db.query(sql, params));

beforeAll(async () => {
  db = await freshDb();
  adminA = await addUser(db, "admin-a@x.test");
  viewerA = await addUser(db, "viewer-a@x.test");
  adminB = await addUser(db, "admin-b@x.test");
  stranger = await addUser(db, "stranger@x.test");
  await q(adminA, "select public.create_organization('Org A')");
  await q(adminB, "select public.create_organization('Org B')");
  await q(adminA, "select public.add_org_member('viewer-a@x.test', 'viewer')");
  await q(adminA, "select public.create_order_with_parcel('Ali','0300','addr','Karachi',1000,1000,1,0.5,null)");
  parcelA = (await db.query<{ id: string }>("select id from public.parcels")).rows[0]!.id;
  await q(adminA, "insert into public.couriers (code, name) values ('TCS','TCS Express')");
  courierA = (await db.query<{ id: string }>("select id from public.couriers")).rows[0]!.id;
});

test("roles: writers write, viewers and org-less users cannot", async () => {
  const create = "select public.create_order_with_parcel('Bo','1','a','c',1,1,1,0.5,null)";
  await expect(q(viewerA, create)).rejects.toThrow(/permission/);
  await expect(q(stranger, create)).rejects.toThrow(/organization/);
});

test("org isolation: other orgs and org-less users see nothing", async () => {
  for (const t of ["parcels", "orders", "couriers", "parcel_status_history", "courier_settlements"]) {
    expect((await q(adminB, `select id from public.${t}`)).rows, t).toHaveLength(0);
    expect((await q(stranger, `select id from public.${t}`)).rows, t).toHaveLength(0);
  }
  expect((await q(viewerA, "select id from public.parcels")).rows).toHaveLength(1);
  expect((await q(adminB, "select id from public.profiles")).rows.map((r: any) => r.id)).toEqual([adminB]);
  expect((await q(adminB, "select id from public.organizations")).rows).toHaveLength(1);
});

test("org isolation: another org's admin cannot act on foreign rows", async () => {
  await expect(q(adminB, `select public.change_parcel_status('${parcelA}','ready_for_dispatch')`)).rejects.toThrow(/not found/i);
  await expect(q(adminB, `select public.set_tracking_number('${parcelA}','ABC123')`)).rejects.toThrow(/not found/i);
  await expect(q(adminB, `select public.raise_complaint('${parcelA}','other','x y z')`)).rejects.toThrow(/not found/i);
  await expect(q(adminB, `select public.set_return_fee('${courierA}', 5)`)).rejects.toThrow(/not found/i);
  await expect(q(adminB, `select public.set_user_role('${viewerA}','super_admin')`)).rejects.toThrow(/not found/i);
  await expect(q(adminB, `select public.remove_org_member('${viewerA}')`)).rejects.toThrow(/not found/i);
  await expect(q(adminB, `select public.create_dispatch_batch('${courierA}', array['${parcelA}']::uuid[])`)).rejects.toThrow();
  // direct writes are blocked by RLS too
  const upd = await q(adminB, `update public.parcels set cod_amount = 1 where id = '${parcelA}' returning id`);
  expect(upd.rows).toHaveLength(0);
});

test("users cannot move themselves into another org", async () => {
  const orgA = (await db.query<{ id: string }>("select id from public.organizations where name='Org A'")).rows[0]!.id;
  await expect(q(adminB, `update public.profiles set org_id = '${orgA}' where id = '${adminB}'`)).rejects.toThrow();
});

test("same codes and batch numbers can exist in different orgs", async () => {
  await q(adminB, "insert into public.couriers (code, name) values ('TCS','TCS B')");
  const n = await db.query("select count(*)::int n from public.couriers where code='TCS'");
  expect((n.rows[0] as any).n).toBe(2);
});

test("parcel lifecycle is enforced server-side", async () => {
  await expect(q(adminA, `select public.change_parcel_status('${parcelA}','delivered')`)).rejects.toThrow(/cannot move/);
  await q(adminA, `select public.change_parcel_status('${parcelA}','ready_for_dispatch')`);
});

test("dispatch, settlement numbering and the finance guard", async () => {
  await q(adminA, `select public.create_dispatch_batch('${courierA}', array['${parcelA}']::uuid[])`);
  const b = await db.query("select batch_no from public.dispatch_batches");
  expect((b.rows[0] as any).batch_no).toMatch(/^DSP-\d{4}-001$/);
  await expect(q(viewerA, `select public.set_return_fee('${courierA}', 5)`)).rejects.toThrow(/permission/);
  await q(adminA, `select public.set_return_fee('${courierA}', 5)`);
});

test("plan parcel limit is enforced", async () => {
  await db.exec("update public.organizations set parcel_limit = 1 where name = 'Org A'");
  await expect(q(adminA, "select public.create_order_with_parcel('Cy','1','a','c',1,1,1,0.5,null)")).rejects.toThrow(/limit/);
});

test("only a super admin manages members; onboarding cannot be repeated", async () => {
  await expect(q(viewerA, "select public.add_org_member('stranger@x.test','viewer')")).rejects.toThrow(/permission|super admin/i);
  await expect(q(adminA, "select public.create_organization('Again')")).rejects.toThrow(/already/);
  await expect(q(adminA, `select public.set_user_role('${adminA}','viewer')`)).rejects.toThrow(/own super admin/);
});

test("audit log records money and role changes, is org-private and append-only", async () => {
  const a = await q(adminA, "select entity, action from public.audit_log");
  const entities = (a.rows as any[]).map((r) => r.entity);
  expect(entities).toContain("couriers");
  expect(entities).toContain("user_roles");
  expect((await q(viewerA, "select id from public.audit_log")).rows).toHaveLength(0);
  const b = (await q(adminB, "select entity_id from public.audit_log")).rows as any[];
  expect(b.every((r) => r.entity_id !== courierA)).toBe(true);
  await expect(q(adminA, "delete from public.audit_log")).rejects.toThrow();
  await expect(q(adminA, "update public.audit_log set action = 'x'")).rejects.toThrow();
});
