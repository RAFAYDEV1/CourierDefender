-- Multi-tenancy: every business row belongs to one organization; a user belongs to one organization.
-- shortcut: one org per user (profiles.org_id); upgrade to a memberships table if users must switch orgs.

create table if not exists public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  plan text not null default 'trial',
  parcel_limit integer,            -- null = unlimited
  created_at timestamptz not null default now()
);
alter table public.organizations enable row level security;
grant select on public.organizations to authenticated;
grant all on public.organizations to service_role;

alter table public.profiles add column if not exists org_id uuid references public.organizations(id);

create or replace function public.current_org() returns uuid
language sql stable security definer set search_path = public as $$
  select org_id from public.profiles where id = auth.uid()
$$;
revoke execute on function public.current_org() from public, anon;
grant execute on function public.current_org() to authenticated;

create or replace function public.require_org() returns uuid
language plpgsql stable security definer set search_path = public as $$
declare _o uuid := public.current_org();
begin
  if _o is null then raise exception 'You do not belong to an organization' using errcode = '42501'; end if;
  return _o;
end $$;
revoke execute on function public.require_org() from public, anon;
grant execute on function public.require_org() to authenticated;

drop policy if exists "Read own org" on public.organizations;
create policy "Read own org" on public.organizations for select to authenticated using (id = public.current_org());

-- org_id on every business table (defaults to the caller's org), backfilled into one default org.
do $$
declare t text; _org uuid;
begin
  foreach t in array array['couriers','orders','dispatch_batches','parcels','parcel_status_history',
                           'courier_settlements','settlement_payments','complaints'] loop
    execute format('alter table public.%I add column if not exists org_id uuid references public.organizations(id) default public.current_org()', t);
  end loop;

  if exists (select 1 from public.profiles) or exists (select 1 from public.couriers) or exists (select 1 from public.orders) then
    select id into _org from public.organizations order by created_at limit 1;
    if _org is null then insert into public.organizations (name) values ('Default organization') returning id into _org; end if;
    update public.profiles set org_id = _org where org_id is null;
    foreach t in array array['couriers','orders','dispatch_batches','parcels','parcel_status_history',
                             'courier_settlements','settlement_payments','complaints'] loop
      execute format('update public.%I set org_id = $1 where org_id is null', t) using _org;
    end loop;
  end if;

  foreach t in array array['couriers','orders','dispatch_batches','parcels','parcel_status_history',
                           'courier_settlements','settlement_payments','complaints'] loop
    execute format('alter table public.%I alter column org_id set not null', t);
    execute format('create index if not exists %I on public.%I (org_id)', t || '_org_idx', t);
    -- Restrictive policy: ANDed with every existing permissive policy, so cross-org access is impossible.
    execute format('drop policy if exists org_isolation on public.%I', t);
    execute format('create policy org_isolation on public.%I as restrictive for all to authenticated using (org_id = public.current_org()) with check (org_id = public.current_org())', t);
  end loop;
end $$;

-- Numbers that were globally unique are now unique per organization.
alter table public.couriers drop constraint if exists couriers_code_key;
alter table public.dispatch_batches drop constraint if exists dispatch_batches_batch_no_key;
alter table public.courier_settlements drop constraint if exists courier_settlements_settlement_no_key;
create unique index if not exists couriers_org_code_uq on public.couriers (org_id, code);
create unique index if not exists dispatch_batches_org_no_uq on public.dispatch_batches (org_id, batch_no);
create unique index if not exists settlements_org_no_uq on public.courier_settlements (org_id, settlement_no);

-- Profiles and roles: only people in your own org are visible; users can no longer edit org_id/email.
drop policy if exists org_isolation on public.profiles;
create policy org_isolation on public.profiles as restrictive for select to authenticated
  using (id = auth.uid() or org_id = public.current_org());
revoke update on public.profiles from authenticated;
grant update (full_name) on public.profiles to authenticated;

drop policy if exists org_isolation on public.user_roles;
create policy org_isolation on public.user_roles as restrictive for select to authenticated
  using (user_id = auth.uid() or user_id in (select id from public.profiles where org_id = public.current_org()));

-- Onboarding: create an organization (caller becomes its super admin) or be added by one.
create or replace function public.create_organization(_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare _id uuid;
begin
  if auth.uid() is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if public.current_org() is not null then raise exception 'You already belong to an organization'; end if;
  if coalesce(trim(_name),'') = '' then raise exception 'Organization name is required'; end if;
  insert into public.organizations (name) values (trim(_name)) returning id into _id;
  update public.profiles set org_id = _id where id = auth.uid();
  delete from public.user_roles where user_id = auth.uid();
  insert into public.user_roles (user_id, role) values (auth.uid(), 'super_admin');
  return _id;
end $$;
revoke execute on function public.create_organization(text) from public, anon;
grant execute on function public.create_organization(text) to authenticated;

create or replace function public.add_org_member(_email text, _role public.app_role) returns void
language plpgsql security definer set search_path = public as $$
declare _org uuid := public.require_org(); _uid uuid; _their uuid;
begin
  if not public.has_role(auth.uid(), 'super_admin') then
    raise exception 'Only a super admin can add members' using errcode = '42501';
  end if;
  select id, org_id into _uid, _their from public.profiles where lower(email) = lower(trim(_email));
  if _uid is null then raise exception 'No account found for that email. Ask them to sign up first.'; end if;
  if _their is not null then raise exception 'That user already belongs to an organization'; end if;
  update public.profiles set org_id = _org where id = _uid;
  delete from public.user_roles where user_id = _uid;
  insert into public.user_roles (user_id, role) values (_uid, _role);
end $$;
revoke execute on function public.add_org_member(text, public.app_role) from public, anon;
grant execute on function public.add_org_member(text, public.app_role) to authenticated;

create or replace function public.remove_org_member(_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare _org uuid := public.require_org();
begin
  if not public.has_role(auth.uid(), 'super_admin') then
    raise exception 'Only a super admin can remove members' using errcode = '42501';
  end if;
  if _user = auth.uid() then raise exception 'You cannot remove yourself'; end if;
  update public.profiles set org_id = null where id = _user and org_id = _org;
  if not found then raise exception 'User not found in your organization'; end if;
  delete from public.user_roles where user_id = _user;
end $$;
revoke execute on function public.remove_org_member(uuid) from public, anon;
grant execute on function public.remove_org_member(uuid) to authenticated;

create or replace function public.set_user_role(_user uuid, _role public.app_role) returns void
language plpgsql security definer set search_path = public as $$
declare _org uuid := public.require_org();
begin
  if not public.has_role(auth.uid(), 'super_admin') then
    raise exception 'Only a super admin can change roles' using errcode = '42501';
  end if;
  if _user = auth.uid() and _role <> 'super_admin' then
    raise exception 'You cannot remove your own super admin role';
  end if;
  if not exists (select 1 from public.profiles where id = _user and org_id = _org) then
    raise exception 'User not found in your organization';
  end if;
  delete from public.user_roles where user_id = _user;
  insert into public.user_roles (user_id, role) values (_user, _role);
end $$;

-- ===== Lifecycle and action functions, now scoped to the caller's organization =====
create or replace function public.change_parcel_status(_parcel uuid, _to public.parcel_status, _note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare _org uuid := public.require_org(); _from public.parcel_status; _name text;
begin
  if not public.can_write(auth.uid()) then
    raise exception 'You do not have permission to change parcel status' using errcode = '42501';
  end if;
  select status into _from from public.parcels where id = _parcel and org_id = _org for update;
  if not found then raise exception 'Parcel not found' using errcode = 'P0002'; end if;
  if _from = _to then return; end if;
  if not public.status_allowed(_from, _to) then raise exception 'A % parcel cannot move to %', _from, _to; end if;
  select coalesce(full_name, email) into _name from public.profiles where id = auth.uid();
  update public.parcels set
    status = _to,
    delivered_at = case when _to = 'delivered' then now() else delivered_at end,
    returned_at = case when _to = 'returned' and returned_at is null then now() else returned_at end,
    return_received_at = case when _to = 'return_received' then now() else return_received_at end,
    dispatched_at = case when _to = 'dispatched' and dispatched_at is null then now() else dispatched_at end
  where id = _parcel;
  insert into public.parcel_status_history (parcel_id, from_status, to_status, changed_by, changed_by_name, note)
  values (_parcel, _from, _to, auth.uid(), _name, nullif(trim(_note), ''));
end $$;

create or replace function public.create_order_with_parcel(
  _customer_name text, _phone text, _address text, _city text,
  _total numeric, _cod numeric, _items int, _weight numeric, _notes text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare _org uuid := public.require_org(); _oid uuid; _pid uuid; _name text; _limit int;
begin
  if not public.can_write(auth.uid()) then
    raise exception 'You do not have permission to create parcels' using errcode = '42501';
  end if;
  if coalesce(trim(_customer_name),'') = '' then raise exception 'Customer name is required'; end if;
  if _cod < 0 or _total < 0 or _items < 1 or _weight <= 0 then raise exception 'Invalid amounts'; end if;
  select parcel_limit into _limit from public.organizations where id = _org;
  if _limit is not null and (select count(*) from public.parcels where org_id = _org) >= _limit then
    raise exception 'Parcel limit of your plan reached (%)', _limit;
  end if;
  insert into public.orders (order_no, customer_name, customer_phone, customer_address, city, total_amount)
  values ('ORD-' || nextval('public.order_no_seq'), trim(_customer_name), nullif(trim(_phone),''),
          nullif(trim(_address),''), nullif(trim(_city),''), _total) returning id into _oid;
  insert into public.parcels (parcel_no, order_id, cod_amount, item_count, weight_kg, notes)
  values ('P-' || nextval('public.parcel_no_seq'), _oid, _cod, _items, _weight, nullif(trim(_notes),'')) returning id into _pid;
  select coalesce(full_name, email) into _name from public.profiles where id = auth.uid();
  insert into public.parcel_status_history (parcel_id, from_status, to_status, changed_by, changed_by_name, note)
  values (_pid, null, 'pending', auth.uid(), _name, 'Parcel created');
  return _pid;
end $$;

create or replace function public.update_parcel_details(
  _parcel uuid, _customer_name text, _phone text, _address text, _city text,
  _cod numeric, _items int, _weight numeric, _notes text default null)
returns void language plpgsql security definer set search_path = public as $$
declare _org uuid := public.require_org(); _oid uuid; _st public.parcel_status;
begin
  if not public.can_write(auth.uid()) then
    raise exception 'You do not have permission to edit parcels' using errcode = '42501';
  end if;
  select order_id, status into _oid, _st from public.parcels where id = _parcel and org_id = _org for update;
  if not found then raise exception 'Parcel not found'; end if;
  if _st not in ('pending','ready_for_dispatch') then raise exception 'Only pre-dispatch parcels can be edited'; end if;
  if coalesce(trim(_customer_name),'') = '' or _cod < 0 or _items < 1 or _weight <= 0 then raise exception 'Invalid values'; end if;
  update public.orders set customer_name = trim(_customer_name), customer_phone = nullif(trim(_phone),''),
    customer_address = nullif(trim(_address),''), city = nullif(trim(_city),'') where id = _oid;
  update public.parcels set cod_amount = _cod, item_count = _items, weight_kg = _weight,
    notes = nullif(trim(_notes),'') where id = _parcel;
end $$;

create or replace function public.close_dispatch_batch(_batch uuid) returns void
language plpgsql security definer set search_path = public as $$
declare _org uuid := public.require_org();
begin
  if not public.can_write(auth.uid()) then
    raise exception 'You do not have permission to close dispatches' using errcode = '42501';
  end if;
  update public.dispatch_batches set status = 'closed' where id = _batch and org_id = _org and status = 'open';
  if not found then raise exception 'Batch not found or already closed'; end if;
end $$;

create or replace function public.set_tracking_number(_parcel uuid, _tracking text) returns void
language plpgsql security definer set search_path = public as $$
declare _org uuid := public.require_org(); _old text; _st public.parcel_status; _name text;
begin
  if not public.can_write(auth.uid()) then
    raise exception 'You do not have permission to edit tracking' using errcode = '42501';
  end if;
  if coalesce(trim(_tracking),'') = '' then raise exception 'Tracking number is required'; end if;
  select tracking_number, status into _old, _st from public.parcels where id = _parcel and org_id = _org for update;
  if not found then raise exception 'Parcel not found'; end if;
  update public.parcels set tracking_number = trim(_tracking) where id = _parcel;
  select coalesce(full_name, email) into _name from public.profiles where id = auth.uid();
  insert into public.parcel_status_history (parcel_id, from_status, to_status, changed_by, changed_by_name, note)
  values (_parcel, _st, _st, auth.uid(), _name, 'Tracking number changed: ' || coalesce(_old,'none') || ' -> ' || trim(_tracking));
end $$;

create or replace function public.raise_complaint(_parcel uuid, _category text, _description text) returns uuid
language plpgsql security definer set search_path = public as $$
declare _org uuid := public.require_org(); _id uuid; _name text;
begin
  if not public.can_write(auth.uid()) then
    raise exception 'You do not have permission to raise complaints' using errcode = '42501';
  end if;
  if coalesce(trim(_description),'') = '' then raise exception 'Description is required'; end if;
  if not exists (select 1 from public.parcels where id = _parcel and org_id = _org) then raise exception 'Parcel not found'; end if;
  select coalesce(full_name, email) into _name from public.profiles where id = auth.uid();
  insert into public.complaints (parcel_id, category, description, created_by, created_by_name)
  values (_parcel, _category, trim(_description), auth.uid(), _name) returning id into _id;
  return _id;
end $$;

create or replace function public.resolve_complaint(_id uuid, _resolution text) returns void
language plpgsql security definer set search_path = public as $$
declare _org uuid := public.require_org(); _name text;
begin
  if not public.can_write(auth.uid()) then
    raise exception 'You do not have permission to resolve complaints' using errcode = '42501';
  end if;
  if coalesce(trim(_resolution),'') = '' then raise exception 'Resolution note is required'; end if;
  select coalesce(full_name, email) into _name from public.profiles where id = auth.uid();
  update public.complaints set status = 'resolved', resolution = trim(_resolution),
    resolved_by_name = _name, resolved_at = now() where id = _id and org_id = _org and status = 'open';
  if not found then raise exception 'Complaint not found or already resolved'; end if;
end $$;

create or replace function public.create_dispatch_batch(_courier uuid, _parcels uuid[], _date date default current_date, _notes text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare _org uuid := public.require_org(); _batch uuid; _no text; _name text; _count int; _pid uuid;
begin
  perform pg_advisory_xact_lock(hashtext('dispatch_batch_no:' || _org::text));
  if not public.can_write(auth.uid()) then
    raise exception 'You do not have permission to create dispatches' using errcode = '42501';
  end if;
  if _parcels is null or array_length(_parcels, 1) is null then raise exception 'Select at least one parcel'; end if;
  if not exists (select 1 from public.couriers where id = _courier and org_id = _org and status = 'active') then
    raise exception 'Courier is not active';
  end if;
  select count(*) into _count from public.parcels
   where id = any(_parcels) and org_id = _org and status in ('pending','ready_for_dispatch');
  if _count <> array_length(_parcels, 1) then raise exception 'Some selected parcels are no longer ready for dispatch'; end if;

  select 'DSP-' || to_char(_date, 'YYYY') || '-' ||
         lpad((coalesce(max(nullif(regexp_replace(batch_no, '^.*-', ''), '')::int), 0) + 1)::text, 3, '0')
    into _no from public.dispatch_batches where org_id = _org and batch_no like 'DSP-' || to_char(_date, 'YYYY') || '-%';

  insert into public.dispatch_batches (batch_no, courier_id, dispatch_date, status, notes, created_by)
  values (_no, _courier, _date, 'open', nullif(trim(_notes), ''), auth.uid()) returning id into _batch;
  select coalesce(full_name, email) into _name from public.profiles where id = auth.uid();
  foreach _pid in array _parcels loop
    insert into public.parcel_status_history (parcel_id, from_status, to_status, changed_by, changed_by_name, note)
    select id, status, 'dispatched', auth.uid(), _name, 'Added to ' || _no from public.parcels where id = _pid;
  end loop;
  update public.parcels set
    courier_id = _courier, dispatch_batch_id = _batch, status = 'dispatched', dispatched_at = now(),
    expected_delivery_date = _date + 3,
    tracking_number = coalesce(tracking_number,
      (select code from public.couriers where id = _courier) || (100000 + floor(random()*899999))::int::text)
  where id = any(_parcels);
  return _batch;
end $$;

create or replace function public.set_return_fee(_courier uuid, _fee numeric) returns void
language plpgsql security definer set search_path = public as $$
declare _org uuid := public.require_org();
begin
  if not public.can_finance(auth.uid()) then
    raise exception 'You do not have permission to change return fees' using errcode = '42501';
  end if;
  if _fee is null or _fee < 0 then raise exception 'Invalid fee'; end if;
  update public.couriers set return_fee = _fee where id = _courier and org_id = _org;
  if not found then raise exception 'Courier not found'; end if;
end $$;

create or replace function public.create_settlement(_courier uuid, _to date, _adjustment numeric default 0, _notes text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare _org uuid := public.require_org(); _id uuid; _no text; _fee numeric; _cnt int; _cod numeric; _df numeric; _rf numeric; _ded numeric;
begin
  perform pg_advisory_xact_lock(hashtext('settlement_no:' || _org::text));
  if not public.can_finance(auth.uid()) then
    raise exception 'You do not have permission to create settlements' using errcode = '42501';
  end if;
  select return_fee into _fee from public.couriers where id = _courier and org_id = _org;
  if not found then raise exception 'Courier not found'; end if;
  create temp table _sp on commit drop as
    select id, status, cod_amount, courier_charges from public.parcels
    where org_id = _org and courier_id = _courier and settlement_id is null
      and status in ('delivered','return_received','return_missing')
      and coalesce(delivered_at, return_received_at, returned_at, updated_at)::date <= _to;
  select count(*),
    coalesce(sum(cod_amount) filter (where status='delivered'),0),
    coalesce(sum(courier_charges) filter (where status='delivered'),0),
    coalesce(sum(courier_charges + _fee) filter (where status='return_received'),0),
    coalesce(sum(cod_amount) filter (where status='return_missing'),0)
  into _cnt,_cod,_df,_rf,_ded from _sp;
  if _cnt = 0 then raise exception 'No unsettled parcels for this courier up to that date'; end if;
  select 'STL-' || to_char(now(),'YYYY') || '-' ||
         lpad((coalesce(max(nullif(regexp_replace(settlement_no,'^.*-',''),'')::int),0) + 1)::text, 3, '0')
    into _no from public.courier_settlements where org_id = _org and settlement_no like 'STL-' || to_char(now(),'YYYY') || '-%';
  insert into public.courier_settlements(settlement_no,courier_id,period_to,parcel_count,cod_collected,delivery_fees,return_fees,deductions,adjustment,net_amount,notes,created_by)
  values (_no,_courier,_to,_cnt,_cod,_df,_rf,_ded,coalesce(_adjustment,0),_cod-_df-_rf+_ded+coalesce(_adjustment,0),_notes,auth.uid())
  returning id into _id;
  update public.parcels set settlement_id = _id where id in (select id from _sp);
  return _id;
end $$;

create or replace function public.record_settlement_payment(_settlement uuid, _amount numeric, _date date, _method text default null, _reference text default null)
returns void language plpgsql security definer set search_path = public as $$
declare _org uuid := public.require_org(); s public.courier_settlements; _new numeric; _st public.payment_status; _nm text;
begin
  if not public.can_finance(auth.uid()) then
    raise exception 'You do not have permission to record payments' using errcode = '42501';
  end if;
  if _amount is null or _amount <= 0 then raise exception 'Amount must be greater than zero'; end if;
  select * into s from public.courier_settlements where id = _settlement and org_id = _org for update;
  if not found then raise exception 'Settlement not found'; end if;
  if s.status = 'paid' then raise exception 'Settlement is already fully paid'; end if;
  _new := s.amount_received + _amount;
  if _new > s.net_amount + 0.009 then raise exception 'Payment exceeds the remaining balance'; end if;
  _st := case when _new >= s.net_amount - 0.009 then 'paid'::public.payment_status else 'partially_paid'::public.payment_status end;
  select full_name into _nm from public.profiles where id = auth.uid();
  insert into public.settlement_payments(settlement_id,amount,paid_on,method,reference,created_by,created_by_name)
  values (_settlement,_amount,coalesce(_date,current_date),_method,_reference,auth.uid(),_nm);
  update public.courier_settlements set amount_received=_new, status=_st, updated_at=now() where id=_settlement;
  update public.parcels set payment_status=_st, updated_at=now() where settlement_id=_settlement;
end $$;

create or replace function public.set_settlement_disputed(_settlement uuid, _note text) returns void
language plpgsql security definer set search_path = public as $$
declare _org uuid := public.require_org();
begin
  if not public.can_finance(auth.uid()) then
    raise exception 'You do not have permission' using errcode = '42501';
  end if;
  update public.courier_settlements set status='disputed', notes=concat_ws(E'\n', notes, 'Dispute: '||_note), updated_at=now()
  where id=_settlement and org_id=_org and status <> 'paid';
  if not found then raise exception 'Settlement not found or already paid'; end if;
  update public.parcels set payment_status='disputed', updated_at=now() where settlement_id=_settlement;
end $$;

create or replace function public.cancel_settlement(_settlement uuid) returns void
language plpgsql security definer set search_path = public as $$
declare _org uuid := public.require_org(); s public.courier_settlements;
begin
  if not public.can_finance(auth.uid()) then
    raise exception 'You do not have permission to cancel settlements' using errcode = '42501';
  end if;
  select * into s from public.courier_settlements where id = _settlement and org_id = _org for update;
  if not found then raise exception 'Settlement not found'; end if;
  if s.amount_received > 0 or exists (select 1 from public.settlement_payments where settlement_id = _settlement) then
    raise exception 'Settlements with recorded payments cannot be cancelled';
  end if;
  update public.parcels set settlement_id = null, payment_status = 'unpaid' where settlement_id = _settlement;
  delete from public.courier_settlements where id = _settlement;
end $$;
