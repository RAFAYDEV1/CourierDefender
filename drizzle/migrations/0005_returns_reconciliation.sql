-- ============ ENUMS ============
create type public.return_condition as enum ('resaleable','damaged','missing_items','refused','unknown');
create type public.return_action    as enum ('restock','discard','reship','pending');

-- ============ RETURN RECORDS ============
create table public.return_records (
  id                  uuid primary key default gen_random_uuid(),
  parcel_id           uuid not null references public.parcels(id) on delete cascade,
  courier_id          uuid references public.couriers(id),
  return_reason       text,
  condition           public.return_condition not null default 'unknown',
  action_taken        public.return_action    not null default 'pending',
  cod_amount          numeric(12,2) not null default 0,
  cod_recovered       numeric(12,2) not null default 0,
  is_settled          boolean not null default false,
  settled_at          timestamptz,
  settled_by          uuid references auth.users(id),
  recorded_by         uuid references auth.users(id),
  recorded_by_name    text,
  notes               text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (parcel_id)
);

grant select, insert, update on public.return_records to authenticated;
grant all on public.return_records to service_role;
alter table public.return_records enable row level security;
create policy "Staff read returns"     on public.return_records for select to authenticated using (true);
create policy "Writers insert returns" on public.return_records for insert to authenticated with check (public.can_write(auth.uid()));
create policy "Writers update returns" on public.return_records for update to authenticated using (public.can_write(auth.uid()));

create index return_records_parcel_idx  on public.return_records (parcel_id);
create index return_records_courier_idx on public.return_records (courier_id);
create index return_records_settled_idx on public.return_records (is_settled);
create index return_records_created_idx on public.return_records (created_at desc);
create trigger return_records_touch before update on public.return_records for each row execute function public.touch_updated_at();

-- ============ record_return() ============
create or replace function public.record_return(
  _parcel        uuid,
  _reason        text                   default null,
  _condition     public.return_condition default 'unknown',
  _action        public.return_action    default 'pending',
  _cod_recovered numeric(12,2)           default 0,
  _notes         text                   default null
)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  _rec_id  uuid;
  _name    text;
  _from    public.parcel_status;
  _cod     numeric(12,2);
  _courier uuid;
  _pay     public.payment_status;
begin
  if not public.can_write(auth.uid()) then
    raise exception 'You do not have permission to record returns' using errcode = '42501';
  end if;

  select status, cod_amount, courier_id
    into _from, _cod, _courier
    from public.parcels where id = _parcel for update;
  if not found then raise exception 'Parcel not found' using errcode = 'P0002'; end if;
  if _from not in ('returned','return_in_transit','delivery_failed') then
    raise exception 'Parcel must be in returned / return_in_transit / delivery_failed state (current: %)', _from;
  end if;

  select coalesce(full_name, email) into _name from public.profiles where id = auth.uid();

  _pay := case
    when _cod_recovered >= _cod then 'paid'
    when _cod_recovered > 0     then 'partially_paid'
    else 'unpaid'
  end::public.payment_status;

  update public.parcels set
    status             = 'return_received',
    return_received_at = now(),
    payment_status     = _pay
  where id = _parcel;

  insert into public.parcel_status_history (parcel_id, from_status, to_status, changed_by, changed_by_name, note)
  values (_parcel, _from, 'return_received', auth.uid(), _name, nullif(trim(coalesce(_notes,'')), ''));

  insert into public.return_records
    (parcel_id, courier_id, return_reason, condition, action_taken, cod_amount, cod_recovered, recorded_by, recorded_by_name, notes)
  values
    (_parcel, _courier, nullif(trim(coalesce(_reason,'')), ''), _condition, _action, _cod, _cod_recovered, auth.uid(), _name, nullif(trim(coalesce(_notes,'')), ''))
  on conflict (parcel_id) do update set
    return_reason  = excluded.return_reason,
    condition      = excluded.condition,
    action_taken   = excluded.action_taken,
    cod_recovered  = excluded.cod_recovered,
    notes          = excluded.notes,
    updated_at     = now()
  returning id into _rec_id;

  return _rec_id;
end;
$$;
revoke execute on function public.record_return(uuid,text,public.return_condition,public.return_action,numeric,text) from public, anon;
grant  execute on function public.record_return(uuid,text,public.return_condition,public.return_action,numeric,text) to authenticated;

-- ============ settle_return() ============
create or replace function public.settle_return(_return_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.can_write(auth.uid()) then
    raise exception 'You do not have permission to settle returns' using errcode = '42501';
  end if;
  update public.return_records set
    is_settled = true,
    settled_at = now(),
    settled_by = auth.uid()
  where id = _return_id and is_settled = false;
  if not found then raise exception 'Return record not found or already settled'; end if;
end;
$$;
revoke execute on function public.settle_return(uuid) from public, anon;
grant  execute on function public.settle_return(uuid) to authenticated;

-- ============ list_returns() ============
create or replace function public.list_returns(
  _courier   uuid                   default null,
  _settled   boolean                default null,
  _condition public.return_condition default null,
  _from      date                   default null,
  _to        date                   default null,
  _q         text                   default null,
  _limit     int                    default 25,
  _offset    int                    default 0
)
returns json language plpgsql stable security definer set search_path = public as $$
declare
  _total bigint;
  _rows  json;
begin
  select count(*) into _total
  from public.return_records rr
  join public.parcels p on p.id = rr.parcel_id
  join public.orders  o on o.id = p.order_id
  left join public.couriers c on c.id = rr.courier_id
  where
    (_courier   is null or rr.courier_id = _courier)
    and (_settled   is null or rr.is_settled = _settled)
    and (_condition is null or rr.condition  = _condition)
    and (_from is null or rr.created_at::date >= _from)
    and (_to   is null or rr.created_at::date <= _to)
    and (_q    is null or _q = '' or (
          p.parcel_no ilike '%'||_q||'%' or
          o.order_no  ilike '%'||_q||'%' or
          o.customer_name ilike '%'||_q||'%'));

  select json_build_object('total', _total, 'rows', coalesce(json_agg(r order by r.created_at desc), '[]'))
  into _rows
  from (
    select
      rr.id,
      rr.parcel_id,
      p.parcel_no,
      o.order_no,
      o.customer_name,
      o.city,
      c.name  as courier_name,
      c.code  as courier_code,
      rr.return_reason,
      rr.condition,
      rr.action_taken,
      rr.cod_amount,
      rr.cod_recovered,
      (rr.cod_amount - rr.cod_recovered) as cod_lost,
      rr.is_settled,
      rr.settled_at,
      rr.recorded_by_name,
      rr.notes,
      rr.created_at
    from public.return_records rr
    join public.parcels  p on p.id = rr.parcel_id
    join public.orders   o on o.id = p.order_id
    left join public.couriers c on c.id = rr.courier_id
    where
      (_courier   is null or rr.courier_id = _courier)
      and (_settled   is null or rr.is_settled = _settled)
      and (_condition is null or rr.condition  = _condition)
      and (_from is null or rr.created_at::date >= _from)
      and (_to   is null or rr.created_at::date <= _to)
      and (_q    is null or _q = '' or (
            p.parcel_no ilike '%'||_q||'%' or
            o.order_no  ilike '%'||_q||'%' or
            o.customer_name ilike '%'||_q||'%'))
    limit _limit offset _offset
  ) r;

  return _rows;
end;
$$;
revoke execute on function public.list_returns(uuid,boolean,public.return_condition,date,date,text,int,int) from public, anon;
grant  execute on function public.list_returns(uuid,boolean,public.return_condition,date,date,text,int,int) to authenticated;

-- ============ reconciliation_summary() ============
create or replace function public.reconciliation_summary()
returns table(
  courier_id    uuid,
  courier_name  text,
  courier_code  text,
  total_returns bigint,
  unsettled     bigint,
  cod_expected  numeric,
  cod_recovered numeric,
  cod_lost      numeric
) language sql stable security definer set search_path = public as $$
  select
    c.id,
    c.name,
    c.code,
    count(rr.id)                                          as total_returns,
    count(rr.id) filter (where not rr.is_settled)         as unsettled,
    coalesce(sum(rr.cod_amount), 0)                       as cod_expected,
    coalesce(sum(rr.cod_recovered), 0)                    as cod_recovered,
    coalesce(sum(rr.cod_amount - rr.cod_recovered), 0)    as cod_lost
  from public.couriers c
  left join public.return_records rr on rr.courier_id = c.id
  group by c.id, c.name, c.code
  order by cod_lost desc, c.name;
$$;
revoke execute on function public.reconciliation_summary() from public, anon;
grant  execute on function public.reconciliation_summary() to authenticated;
