-- Leftover features: order+parcel creation, parcel edit, batch close, role management, settlement cancel.

-- Race-free numbering, seeded above existing numbers.
create sequence if not exists public.order_no_seq;
create sequence if not exists public.parcel_no_seq;
select setval('public.order_no_seq', greatest(coalesce((select max(nullif(regexp_replace(order_no,'\D','','g'),'')::bigint) from public.orders), 0), 1), true);
select setval('public.parcel_no_seq', greatest(coalesce((select max(nullif(regexp_replace(parcel_no,'\D','','g'),'')::bigint) from public.parcels), 0), 1), true);

create or replace function public.create_order_with_parcel(
  _customer_name text, _phone text, _address text, _city text,
  _total numeric, _cod numeric, _items int, _weight numeric, _notes text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare _oid uuid; _pid uuid; _name text;
begin
  if not public.can_write(auth.uid()) then
    raise exception 'You do not have permission to create parcels' using errcode = '42501';
  end if;
  if coalesce(trim(_customer_name),'') = '' then raise exception 'Customer name is required'; end if;
  if _cod < 0 or _total < 0 or _items < 1 or _weight <= 0 then raise exception 'Invalid amounts'; end if;

  insert into public.orders (order_no, customer_name, customer_phone, customer_address, city, total_amount)
  values ('ORD-' || nextval('public.order_no_seq'), trim(_customer_name), nullif(trim(_phone),''),
          nullif(trim(_address),''), nullif(trim(_city),''), _total)
  returning id into _oid;

  insert into public.parcels (parcel_no, order_id, cod_amount, item_count, weight_kg, notes)
  values ('P-' || nextval('public.parcel_no_seq'), _oid, _cod, _items, _weight, nullif(trim(_notes),''))
  returning id into _pid;

  select coalesce(full_name, email) into _name from public.profiles where id = auth.uid();
  insert into public.parcel_status_history (parcel_id, from_status, to_status, changed_by, changed_by_name, note)
  values (_pid, null, 'pending', auth.uid(), _name, 'Parcel created');
  return _pid;
end $$;
revoke execute on function public.create_order_with_parcel(text,text,text,text,numeric,numeric,int,numeric,text) from public, anon;
grant execute on function public.create_order_with_parcel(text,text,text,text,numeric,numeric,int,numeric,text) to authenticated;

-- Edit a parcel + its order while it is still pre-dispatch.
create or replace function public.update_parcel_details(
  _parcel uuid, _customer_name text, _phone text, _address text, _city text,
  _cod numeric, _items int, _weight numeric, _notes text default null)
returns void language plpgsql security definer set search_path = public as $$
declare _oid uuid; _st public.parcel_status;
begin
  if not public.can_write(auth.uid()) then
    raise exception 'You do not have permission to edit parcels' using errcode = '42501';
  end if;
  select order_id, status into _oid, _st from public.parcels where id = _parcel for update;
  if not found then raise exception 'Parcel not found'; end if;
  if _st not in ('pending','ready_for_dispatch') then raise exception 'Only pre-dispatch parcels can be edited'; end if;
  if coalesce(trim(_customer_name),'') = '' or _cod < 0 or _items < 1 or _weight <= 0 then raise exception 'Invalid values'; end if;
  update public.orders set customer_name = trim(_customer_name), customer_phone = nullif(trim(_phone),''),
    customer_address = nullif(trim(_address),''), city = nullif(trim(_city),'') where id = _oid;
  update public.parcels set cod_amount = _cod, item_count = _items, weight_kg = _weight,
    notes = nullif(trim(_notes),'') where id = _parcel;
end $$;
revoke execute on function public.update_parcel_details(uuid,text,text,text,text,numeric,int,numeric,text) from public, anon;
grant execute on function public.update_parcel_details(uuid,text,text,text,text,numeric,int,numeric,text) to authenticated;

-- Close an open batch (all parcels must have left 'dispatched' or the user confirms by closing anyway).
create or replace function public.close_dispatch_batch(_batch uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.can_write(auth.uid()) then
    raise exception 'You do not have permission to close dispatches' using errcode = '42501';
  end if;
  update public.dispatch_batches set status = 'closed' where id = _batch and status = 'open';
  if not found then raise exception 'Batch not found or already closed'; end if;
end $$;
revoke execute on function public.close_dispatch_batch(uuid) from public, anon;
grant execute on function public.close_dispatch_batch(uuid) to authenticated;

-- Role management (super admin only). One role per user; cannot demote yourself.
create or replace function public.set_user_role(_user uuid, _role public.app_role)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_role(auth.uid(), 'super_admin') then
    raise exception 'Only a super admin can change roles' using errcode = '42501';
  end if;
  if _user = auth.uid() and _role <> 'super_admin' then
    raise exception 'You cannot remove your own super admin role';
  end if;
  delete from public.user_roles where user_id = _user;
  insert into public.user_roles (user_id, role) values (_user, _role);
end $$;
revoke execute on function public.set_user_role(uuid, public.app_role) from public, anon;
grant execute on function public.set_user_role(uuid, public.app_role) to authenticated;

-- Cancel a settlement that has no payments: releases its parcels for re-settlement.
create or replace function public.cancel_settlement(_settlement uuid)
returns void language plpgsql security definer set search_path = public as $$
declare s public.courier_settlements;
begin
  if not public.can_finance(auth.uid()) then
    raise exception 'You do not have permission to cancel settlements' using errcode = '42501';
  end if;
  select * into s from public.courier_settlements where id = _settlement for update;
  if not found then raise exception 'Settlement not found'; end if;
  if s.amount_received > 0 or exists (select 1 from public.settlement_payments where settlement_id = _settlement) then
    raise exception 'Settlements with recorded payments cannot be cancelled';
  end if;
  update public.parcels set settlement_id = null, payment_status = 'unpaid' where settlement_id = _settlement;
  delete from public.courier_settlements where id = _settlement;
end $$;
revoke execute on function public.cancel_settlement(uuid) from public, anon;
grant execute on function public.cancel_settlement(uuid) to authenticated;
