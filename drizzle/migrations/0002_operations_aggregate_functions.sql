-- ===== DASHBOARD SUMMARY =====
create or replace function public.dashboard_summary()
returns json language sql stable security definer set search_path = public as $$
  select json_build_object(
    'total_orders', (select count(*) from public.orders),
    'total_parcels', (select count(*) from public.parcels),
    'pending', (select count(*) from public.parcels where status in ('pending','ready_for_dispatch')),
    'dispatched', (select count(*) from public.parcels where dispatched_at is not null),
    'in_flight', (select count(*) from public.parcels where status in ('dispatched','in_transit','out_for_delivery')),
    'in_transit', (select count(*) from public.parcels where status = 'in_transit'),
    'delivered', (select count(*) from public.parcels where status = 'delivered'),
    'failed', (select count(*) from public.parcels where status = 'delivery_failed'),
    'returned_reported', (select count(*) from public.parcels where status in ('returned','return_in_transit','return_received','return_missing')),
    'returns_pending', (select count(*) from public.parcels where status in ('returned','return_in_transit')),
    'returns_received', (select count(*) from public.parcels where status = 'return_received'),
    'returns_missing', (select count(*) from public.parcels where status = 'return_missing'),
    'cancelled', (select count(*) from public.parcels where status = 'cancelled'),
    'cod_delivered', (select coalesce(sum(cod_amount),0) from public.parcels where status = 'delivered'),
    'cod_in_flight', (select coalesce(sum(cod_amount),0) from public.parcels where status in ('dispatched','in_transit','out_for_delivery')),
    'courier_charges_total', (select coalesce(sum(courier_charges),0) from public.parcels where dispatched_at is not null),
    'courier_charges_outstanding', (select coalesce(sum(courier_charges),0) from public.parcels where dispatched_at is not null and payment_status in ('unpaid','partially_paid')),
    'overdue', (select count(*) from public.parcels
                 where status in ('dispatched','in_transit','out_for_delivery')
                   and expected_delivery_date is not null
                   and expected_delivery_date < current_date),
    'active_couriers', (select count(*) from public.couriers where status = 'active'),
    'open_batches', (select count(*) from public.dispatch_batches where status = 'open')
  )
$$;
grant execute on function public.dashboard_summary() to authenticated;

-- ===== TRENDS =====
create or replace function public.parcel_trends(_days integer default 21)
returns table (day date, dispatched bigint, delivered bigint, returned bigint)
language sql stable security definer set search_path = public as $$
  select d::date as day,
    (select count(*) from public.parcels p where p.dispatched_at::date = d::date),
    (select count(*) from public.parcels p where p.delivered_at::date = d::date),
    (select count(*) from public.parcels p where p.returned_at::date = d::date)
  from generate_series(current_date - (_days - 1), current_date, interval '1 day') d
  order by d
$$;
grant execute on function public.parcel_trends(integer) to authenticated;

-- ===== COURIER PERFORMANCE =====
create or replace function public.courier_performance(_from date default null, _to date default null)
returns table (
  courier_id uuid, code text, name text, status public.courier_status,
  total bigint, delivered bigint, in_flight bigint, failed bigint,
  returned bigint, returns_received bigint, returns_missing bigint,
  avg_delivery_days numeric, charges numeric, outstanding numeric, cod_delivered numeric
)
language sql stable security definer set search_path = public as $$
  select c.id, c.code, c.name, c.status,
    count(p.id),
    count(p.id) filter (where p.status = 'delivered'),
    count(p.id) filter (where p.status in ('dispatched','in_transit','out_for_delivery')),
    count(p.id) filter (where p.status = 'delivery_failed'),
    count(p.id) filter (where p.status in ('returned','return_in_transit','return_received','return_missing')),
    count(p.id) filter (where p.status = 'return_received'),
    count(p.id) filter (where p.status = 'return_missing'),
    round(avg(extract(epoch from (p.delivered_at - p.dispatched_at)) / 86400.0) filter (where p.delivered_at is not null), 1),
    coalesce(sum(p.courier_charges), 0),
    coalesce(sum(p.courier_charges) filter (where p.payment_status in ('unpaid','partially_paid')), 0),
    coalesce(sum(p.cod_amount) filter (where p.status = 'delivered'), 0)
  from public.couriers c
  left join public.parcels p on p.courier_id = c.id
    and (_from is null or p.dispatched_at::date >= _from)
    and (_to is null or p.dispatched_at::date <= _to)
  group by c.id, c.code, c.name, c.status
  order by count(p.id) desc, c.name
$$;
grant execute on function public.courier_performance(date, date) to authenticated;

-- ===== PARCEL SEARCH (server-side filtering + pagination) =====
create or replace function public.search_parcels(
  _q text default null,
  _statuses public.parcel_status[] default null,
  _courier uuid default null,
  _payment public.payment_status[] default null,
  _from date default null,
  _to date default null,
  _batch uuid default null,
  _limit integer default 25,
  _offset integer default 0
)
returns json language sql stable security definer set search_path = public as $$
  with filtered as (
    select p.*, o.order_no, o.customer_name, o.customer_phone, o.city,
           c.name as courier_name, c.code as courier_code,
           b.batch_no
    from public.parcels p
    join public.orders o on o.id = p.order_id
    left join public.couriers c on c.id = p.courier_id
    left join public.dispatch_batches b on b.id = p.dispatch_batch_id
    where (_statuses is null or p.status = any(_statuses))
      and (_courier is null or p.courier_id = _courier)
      and (_payment is null or p.payment_status = any(_payment))
      and (_batch is null or p.dispatch_batch_id = _batch)
      and (_from is null or coalesce(p.dispatched_at::date, p.created_at::date) >= _from)
      and (_to is null or coalesce(p.dispatched_at::date, p.created_at::date) <= _to)
      and (
        _q is null or _q = '' or
        p.parcel_no ilike '%' || _q || '%' or
        coalesce(p.tracking_number,'') ilike '%' || _q || '%' or
        o.order_no ilike '%' || _q || '%' or
        o.customer_name ilike '%' || _q || '%' or
        coalesce(o.customer_phone,'') ilike '%' || _q || '%'
      )
  )
  select json_build_object(
    'total', (select count(*) from filtered),
    'rows', coalesce((
      select json_agg(row_to_json(t)) from (
        select id, parcel_no, order_no, customer_name, customer_phone, city,
               courier_name, courier_code, batch_no, tracking_number,
               cod_amount, courier_charges, item_count, weight_kg,
               status, payment_status, dispatched_at, expected_delivery_date,
               delivered_at, returned_at, return_received_at, created_at
        from filtered
        order by coalesce(dispatched_at, created_at) desc, parcel_no desc
        limit greatest(1, least(_limit, 100)) offset greatest(0, _offset)
      ) t
    ), '[]'::json)
  )
$$;
grant execute on function public.search_parcels(text, public.parcel_status[], uuid, public.payment_status[], date, date, uuid, integer, integer) to authenticated;

-- ===== GLOBAL SEARCH =====
create or replace function public.global_search(_q text)
returns json language sql stable security definer set search_path = public as $$
  select json_build_object(
    'parcels', coalesce((select json_agg(row_to_json(t)) from (
      select p.id, p.parcel_no, p.status::text, o.customer_name, p.tracking_number
      from public.parcels p join public.orders o on o.id = p.order_id
      where p.parcel_no ilike '%'||_q||'%' or coalesce(p.tracking_number,'') ilike '%'||_q||'%'
      order by p.created_at desc limit 5) t), '[]'::json),
    'orders', coalesce((select json_agg(row_to_json(t)) from (
      select o.id, o.order_no, o.customer_name, o.city,
             (select p.id from public.parcels p where p.order_id = o.id limit 1) as parcel_id
      from public.orders o
      where o.order_no ilike '%'||_q||'%' or o.customer_name ilike '%'||_q||'%'
         or coalesce(o.customer_phone,'') ilike '%'||_q||'%'
      order by o.created_at desc limit 5) t), '[]'::json),
    'batches', coalesce((select json_agg(row_to_json(t)) from (
      select b.id, b.batch_no, b.dispatch_date, c.name as courier_name
      from public.dispatch_batches b join public.couriers c on c.id = b.courier_id
      where b.batch_no ilike '%'||_q||'%'
      order by b.dispatch_date desc limit 5) t), '[]'::json),
    'couriers', coalesce((select json_agg(row_to_json(t)) from (
      select c.id, c.code, c.name, c.status::text
      from public.couriers c
      where c.name ilike '%'||_q||'%' or c.code ilike '%'||_q||'%'
      order by c.name limit 5) t), '[]'::json)
  )
$$;
grant execute on function public.global_search(text) to authenticated;

-- ===== DISPATCH BATCH ROLLUPS =====
create or replace function public.dispatch_batch_list(_courier uuid default null, _limit integer default 50, _offset integer default 0)
returns json language sql stable security definer set search_path = public as $$
  with agg as (
    select b.id, b.batch_no, b.dispatch_date, b.status, b.notes, b.created_at,
           c.name as courier_name, c.code as courier_code,
           count(p.id) as parcel_count,
           coalesce(sum(p.cod_amount),0) as cod_total,
           coalesce(sum(p.weight_kg),0) as weight_total,
           coalesce(sum(p.courier_charges),0) as charges_total,
           count(p.id) filter (where p.status = 'delivered') as delivered,
           count(p.id) filter (where p.status in ('dispatched','in_transit','out_for_delivery')) as pending,
           count(p.id) filter (where p.status in ('returned','return_in_transit','return_received','return_missing')) as returned
    from public.dispatch_batches b
    join public.couriers c on c.id = b.courier_id
    left join public.parcels p on p.dispatch_batch_id = b.id
    where (_courier is null or b.courier_id = _courier)
    group by b.id, c.name, c.code
  )
  select json_build_object(
    'total', (select count(*) from agg),
    'rows', coalesce((select json_agg(row_to_json(t)) from (
      select * from agg order by dispatch_date desc, batch_no desc
      limit greatest(1, least(_limit,100)) offset greatest(0,_offset)) t), '[]'::json)
  )
$$;
grant execute on function public.dispatch_batch_list(uuid, integer, integer) to authenticated;