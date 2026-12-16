-- Append-only audit trail for money, roles and dispatch changes. Readable by the org's super admins.
create table if not exists public.audit_log (
  id bigint generated always as identity primary key,
  org_id uuid references public.organizations(id) default public.current_org(),
  actor uuid default auth.uid(),
  actor_name text,
  action text not null,           -- INSERT | UPDATE | DELETE
  entity text not null,           -- table name
  entity_id uuid,
  before jsonb,
  after jsonb,
  at timestamptz not null default now()
);
create index if not exists audit_log_org_at_idx on public.audit_log (org_id, at desc);
alter table public.audit_log enable row level security;
revoke all on public.audit_log from authenticated, anon;
grant select on public.audit_log to authenticated;
grant all on public.audit_log to service_role;
drop policy if exists "Admins read audit" on public.audit_log;
create policy "Admins read audit" on public.audit_log for select to authenticated
  using (org_id = public.current_org() and public.has_role(auth.uid(), 'super_admin'));

create or replace function public.audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare _row jsonb := to_jsonb(coalesce(new, old)); _org uuid;
begin
  _org := coalesce((_row->>'org_id')::uuid, public.current_org());
  insert into public.audit_log (org_id, actor_name, action, entity, entity_id, before, after)
  values (_org, (select coalesce(full_name, email) from public.profiles where id = auth.uid()),
          tg_op, tg_table_name, (_row->>'id')::uuid,
          case when tg_op <> 'INSERT' then to_jsonb(old) end,
          case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return coalesce(new, old);
end $$;
revoke execute on function public.audit_row() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['couriers','dispatch_batches','courier_settlements','settlement_payments','complaints','user_roles'] loop
    execute format('drop trigger if exists audit_%1$s on public.%1$I', t);
    execute format('create trigger audit_%1$s after insert or update or delete on public.%1$I for each row execute function public.audit_row()', t);
  end loop;
end $$;
