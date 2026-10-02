create or replace function public.change_parcel_status(_parcel uuid, _to public.parcel_status, _note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  _from public.parcel_status;
  _name text;
begin
  if not public.can_write(auth.uid()) then
    raise exception 'You do not have permission to change parcel status' using errcode = '42501';
  end if;
  select status into _from from public.parcels where id = _parcel for update;
  if not found then raise exception 'Parcel not found' using errcode = 'P0002'; end if;
  if _from = _to then return; end if;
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
end;
$$;
revoke execute on function public.change_parcel_status(uuid, public.parcel_status, text) from public, anon;
grant execute on function public.change_parcel_status(uuid, public.parcel_status, text) to authenticated;

create or replace function public.create_dispatch_batch(_courier uuid, _parcels uuid[], _date date default current_date, _notes text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  _batch uuid;
  _no text;
  _name text;
  _count int;
  _pid uuid;
begin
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
revoke execute on function public.create_dispatch_batch(uuid, uuid[], date, text) from public, anon;
grant execute on function public.create_dispatch_batch(uuid, uuid[], date, text) to authenticated;