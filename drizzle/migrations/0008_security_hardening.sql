-- Security hardening. Safe to re-run.

-- 1) Signup no longer grants any role (and no email grants super_admin).
--    A super admin assigns roles on the Users page. Bootstrap the first one with SQL:
--      insert into public.user_roles (user_id, role) select id, 'super_admin' from auth.users where email = '<you>';
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name, email)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email,'@',1)), new.email)
  on conflict (id) do nothing;
  return new;
end;
$$;

-- 2) Only users holding a role can read business data.
create or replace function public.is_staff(_user_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = _user_id)
$$;
revoke execute on function public.is_staff(uuid) from public, anon;
grant execute on function public.is_staff(uuid) to authenticated;

drop policy if exists "Staff can read profiles" on public.profiles;
drop policy if exists "Read own or admin profiles" on public.profiles;
create policy "Read own or admin profiles" on public.profiles for select to authenticated
  using (auth.uid() = id or public.has_role(auth.uid(),'super_admin'));
drop policy if exists "Staff can read roles" on public.user_roles;
drop policy if exists "Read own or admin roles" on public.user_roles;
create policy "Read own or admin roles" on public.user_roles for select to authenticated
  using (user_id = auth.uid() or public.has_role(auth.uid(),'super_admin'));

do $$
declare p record;
begin
  for p in select * from (values
    ('couriers','Staff read couriers'), ('orders','Staff read orders'), ('dispatch_batches','Staff read batches'),
    ('parcels','Staff read parcels'), ('parcel_status_history','Staff read history'),
    ('courier_settlements','Staff read settlements'), ('settlement_payments','Staff read settlement payments'),
    ('complaints','Staff read complaints')) as t(tbl, pol)
  loop
    execute format('drop policy if exists %I on public.%I', p.pol, p.tbl);
    execute format('create policy %I on public.%I for select to authenticated using (public.is_staff(auth.uid()))', p.pol, p.tbl);
  end loop;
end $$;

-- Read functions ran as owner and bypassed RLS; run them as the caller instead.
alter function public.dashboard_summary() security invoker;
alter function public.parcel_trends(integer) security invoker;
alter function public.courier_performance(date, date) security invoker;
alter function public.search_parcels(text, public.parcel_status[], uuid, public.payment_status[], date, date, uuid, integer, integer) security invoker;
alter function public.global_search(text) security invoker;
alter function public.dispatch_batch_list(uuid, integer, integer) security invoker;
alter function public.courier_payables() security invoker;

-- 3) Functions added later were executable by anon (Postgres grants PUBLIC by default).
revoke execute on function public.courier_payables() from public, anon;
revoke execute on function public.create_settlement(uuid,date,numeric,text) from public, anon;
revoke execute on function public.record_settlement_payment(uuid,numeric,date,text,text) from public, anon;
revoke execute on function public.set_settlement_disputed(uuid,text) from public, anon;
revoke execute on function public.can_finance(uuid) from public, anon;
revoke execute on function public.can_write(uuid) from public, anon;
revoke execute on function public.has_role(uuid, public.app_role) from public, anon;
revoke execute on function public.status_path(public.parcel_status) from public, anon;

-- 4) Return fee: finance only (RPC), and blocked for direct table updates.
create or replace function public.set_return_fee(_courier uuid, _fee numeric)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.can_finance(auth.uid()) then
    raise exception 'You do not have permission to change return fees' using errcode = '42501';
  end if;
  if _fee is null or _fee < 0 then raise exception 'Invalid fee'; end if;
  update public.couriers set return_fee = _fee where id = _courier;
  if not found then raise exception 'Courier not found'; end if;
end $$;
revoke execute on function public.set_return_fee(uuid, numeric) from public, anon;
grant execute on function public.set_return_fee(uuid, numeric) to authenticated;

create or replace function public.guard_return_fee() returns trigger language plpgsql as $$
begin
  if new.return_fee is distinct from old.return_fee and not public.can_finance(auth.uid()) then
    raise exception 'Only finance roles can change return fees' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists couriers_guard_return_fee on public.couriers;
create trigger couriers_guard_return_fee before update on public.couriers
  for each row execute function public.guard_return_fee();

-- 5) Enforce the parcel lifecycle on the server (mirrors NEXT_STATUSES in src/lib/status.ts).
create or replace function public.status_allowed(_from public.parcel_status, _to public.parcel_status)
returns boolean language sql immutable as $$
  select _to = any (case _from
    when 'pending' then array['ready_for_dispatch','cancelled']
    when 'ready_for_dispatch' then array['dispatched','cancelled']
    when 'dispatched' then array['in_transit','delivery_failed']
    when 'in_transit' then array['out_for_delivery','delivery_failed']
    when 'out_for_delivery' then array['delivered','delivery_failed']
    when 'delivered' then array['returned']
    when 'delivery_failed' then array['returned','out_for_delivery']
    when 'returned' then array['return_in_transit','return_missing']
    when 'return_in_transit' then array['return_received','return_missing']
    when 'return_missing' then array['return_received','complaint_raised']
    when 'complaint_raised' then array['return_received','return_missing']
    else array[]::text[] end::public.parcel_status[])
$$;
revoke execute on function public.status_allowed(public.parcel_status, public.parcel_status) from public, anon;
grant execute on function public.status_allowed(public.parcel_status, public.parcel_status) to authenticated;

create or replace function public.change_parcel_status(_parcel uuid, _to public.parcel_status, _note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare _from public.parcel_status; _name text;
begin
  if not public.can_write(auth.uid()) then
    raise exception 'You do not have permission to change parcel status' using errcode = '42501';
  end if;
  select status into _from from public.parcels where id = _parcel for update;
  if not found then raise exception 'Parcel not found' using errcode = 'P0002'; end if;
  if _from = _to then return; end if;
  if not public.status_allowed(_from, _to) then
    raise exception 'A % parcel cannot move to %', _from, _to;
  end if;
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
revoke execute on function public.change_parcel_status(uuid, public.parcel_status, text) from public, anon;
grant execute on function public.change_parcel_status(uuid, public.parcel_status, text) to authenticated;

-- 6) Race-free batch and settlement numbering (advisory lock inside the existing functions).
create or replace function public.create_dispatch_batch(_courier uuid, _parcels uuid[], _date date default current_date, _notes text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  _batch uuid;
  _no text;
  _name text;
  _count int;
  _pid uuid;
begin
  perform pg_advisory_xact_lock(hashtext('dispatch_batch_no'));
  if not public.can_write(auth.uid()) then
    raise exception 'You do not have permission to create dispatches' using errcode = '42501';
  end if;
  if _parcels is null or array_length(_parcels, 1) is null then
    raise exception 'Select at least one parcel';
  end if;
  if not exists (select 1 from public.couriers where id = _courier and status = 'active') then
    raise exception 'Courier is not active';
  end if;
  select count(*) into _count from public.parcels
   where id = any(_parcels) and status in ('pending','ready_for_dispatch');
  if _count <> array_length(_parcels, 1) then
    raise exception 'Some selected parcels are no longer ready for dispatch';
  end if;

  select 'DSP-' || to_char(_date, 'YYYY') || '-' ||
         lpad((coalesce(max(nullif(regexp_replace(batch_no, '^.*-', ''), '')::int), 0) + 1)::text, 3, '0')
    into _no from public.dispatch_batches where batch_no like 'DSP-' || to_char(_date, 'YYYY') || '-%';

  insert into public.dispatch_batches (batch_no, courier_id, dispatch_date, status, notes, created_by)
  values (_no, _courier, _date, 'open', nullif(trim(_notes), ''), auth.uid())
  returning id into _batch;

  select coalesce(full_name, email) into _name from public.profiles where id = auth.uid();

  foreach _pid in array _parcels loop
    insert into public.parcel_status_history (parcel_id, from_status, to_status, changed_by, changed_by_name, note)
    select id, status, 'dispatched', auth.uid(), _name, 'Added to ' || _no from public.parcels where id = _pid;
  end loop;

  update public.parcels set
    courier_id = _courier,
    dispatch_batch_id = _batch,
    status = 'dispatched',
    dispatched_at = now(),
    expected_delivery_date = _date + 3,
    tracking_number = coalesce(tracking_number,
      (select code from public.couriers where id = _courier) || (100000 + floor(random()*899999))::int::text)
  where id = any(_parcels);

  return _batch;
end;
$$;

CREATE OR REPLACE FUNCTION public.create_settlement(_courier uuid, _to date, _adjustment numeric DEFAULT 0, _notes text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _id uuid; _no text; _fee numeric; _cnt int; _cod numeric; _df numeric; _rf numeric; _ded numeric; _seq int;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('settlement_no'));
  IF NOT public.can_finance(auth.uid()) THEN RAISE EXCEPTION 'You do not have permission to create settlements'; END IF;
  SELECT return_fee INTO _fee FROM couriers WHERE id=_courier;
  IF NOT FOUND THEN RAISE EXCEPTION 'Courier not found'; END IF;
  CREATE TEMP TABLE _sp ON COMMIT DROP AS
    SELECT id, status, cod_amount, courier_charges FROM parcels
    WHERE courier_id=_courier AND settlement_id IS NULL
      AND status IN ('delivered','return_received','return_missing')
      AND coalesce(delivered_at, return_received_at, returned_at, updated_at)::date <= _to;
  SELECT count(*),
    coalesce(sum(cod_amount) FILTER (WHERE status='delivered'),0),
    coalesce(sum(courier_charges) FILTER (WHERE status='delivered'),0),
    coalesce(sum(courier_charges + _fee) FILTER (WHERE status='return_received'),0),
    coalesce(sum(cod_amount) FILTER (WHERE status='return_missing'),0)
  INTO _cnt,_cod,_df,_rf,_ded FROM _sp;
  IF _cnt = 0 THEN RAISE EXCEPTION 'No unsettled parcels for this courier up to that date'; END IF;
  SELECT count(*)+1 INTO _seq FROM courier_settlements WHERE extract(year FROM created_at)=extract(year FROM now());
  _no := 'STL-' || to_char(now(),'YYYY') || '-' || lpad(_seq::text,3,'0');
  INSERT INTO courier_settlements(settlement_no,courier_id,period_to,parcel_count,cod_collected,delivery_fees,return_fees,deductions,adjustment,net_amount,notes,created_by)
  VALUES (_no,_courier,_to,_cnt,_cod,_df,_rf,_ded,coalesce(_adjustment,0),_cod-_df-_rf+_ded+coalesce(_adjustment,0),_notes,auth.uid())
  RETURNING id INTO _id;
  UPDATE parcels SET settlement_id=_id WHERE id IN (SELECT id FROM _sp);
  RETURN _id;
END $$;
