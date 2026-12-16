-- ===== 0000 =====
-- ============ ENUMS ============
DO $$ BEGIN
  create type public.app_role as enum ('super_admin','operations_manager','warehouse_staff','accounts_staff','viewer');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  create type public.parcel_status as enum (
    'pending','ready_for_dispatch','dispatched','in_transit','out_for_delivery',
    'delivered','delivery_failed','returned','return_in_transit','return_received',
    'return_missing','complaint_raised','cancelled'
  );
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  create type public.courier_status as enum ('active','inactive');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  create type public.payment_status as enum ('unpaid','partially_paid','paid','disputed');
EXCEPTION WHEN duplicate_object THEN null; END $$;

-- ============ PROFILES ============
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  email text,
  created_at timestamptz not null default now()
);
grant select, insert, update on public.profiles to authenticated;
grant all on public.profiles to service_role;
alter table public.profiles enable row level security;
create policy "Staff can read profiles" on public.profiles for select to authenticated using (true);
create policy "Users update own profile" on public.profiles for update to authenticated using (auth.uid() = id);

-- ============ ROLES ============
create table if not exists public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.app_role not null,
  created_at timestamptz not null default now(),
  unique (user_id, role)
);
grant select on public.user_roles to authenticated;
grant all on public.user_roles to service_role;
alter table public.user_roles enable row level security;

create or replace function public.has_role(_user_id uuid, _role public.app_role)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = _user_id and role = _role)
$$;

create or replace function public.can_write(_user_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.user_roles
    where user_id = _user_id
      and role in ('super_admin','operations_manager','warehouse_staff')
  )
$$;

grant execute on function public.has_role(uuid, public.app_role) to authenticated;
grant execute on function public.can_write(uuid) to authenticated;

create policy "Staff can read roles" on public.user_roles for select to authenticated using (true);
create policy "Super admins manage roles" on public.user_roles for all to authenticated
  using (public.has_role(auth.uid(),'super_admin')) with check (public.has_role(auth.uid(),'super_admin'));

-- auto profile + default role on signup
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name, email)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email,'@',1)), new.email)
  on conflict (id) do nothing;

  insert into public.user_roles (user_id, role)
  values (new.id, 'viewer'::public.app_role)
  on conflict (user_id, role) do nothing;
  return new;
end;
$$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ============ TIMESTAMP HELPER ============
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end;
$$;

-- ============ COURIERS ============
create table if not exists public.couriers (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  contact_person text,
  phone text,
  email text,
  address text,
  payment_terms text,
  status public.courier_status not null default 'active',
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
grant select, insert, update, delete on public.couriers to authenticated;
grant all on public.couriers to service_role;
alter table public.couriers enable row level security;
create policy "Staff read couriers" on public.couriers for select to authenticated using (true);
create policy "Writers insert couriers" on public.couriers for insert to authenticated with check (public.can_write(auth.uid()));
create policy "Writers update couriers" on public.couriers for update to authenticated using (public.can_write(auth.uid()));
create policy "Super admins delete couriers" on public.couriers for delete to authenticated using (public.has_role(auth.uid(),'super_admin'));
create trigger couriers_touch before update on public.couriers for each row execute function public.touch_updated_at();

-- ============ ORDERS ============
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  order_no text not null unique,
  customer_name text not null,
  customer_phone text,
  customer_address text,
  city text,
  total_amount numeric(12,2) not null default 0,
  created_at timestamptz not null default now()
);
grant select, insert, update, delete on public.orders to authenticated;
grant all on public.orders to service_role;
alter table public.orders enable row level security;
create policy "Staff read orders" on public.orders for select to authenticated using (true);
create policy "Writers insert orders" on public.orders for insert to authenticated with check (public.can_write(auth.uid()));
create policy "Writers update orders" on public.orders for update to authenticated using (public.can_write(auth.uid()));
create index if not exists orders_customer_name_idx on public.orders (lower(customer_name));
create index if not exists orders_phone_idx on public.orders (customer_phone);

-- ============ DISPATCH BATCHES ============
create table if not exists public.dispatch_batches (
  id uuid primary key default gen_random_uuid(),
  batch_no text not null unique,
  courier_id uuid not null references public.couriers(id),
  dispatch_date date not null default current_date,
  status text not null default 'closed',
  notes text,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
grant select, insert, update, delete on public.dispatch_batches to authenticated;
grant all on public.dispatch_batches to service_role;
alter table public.dispatch_batches enable row level security;
create policy "Staff read batches" on public.dispatch_batches for select to authenticated using (true);
create policy "Writers insert batches" on public.dispatch_batches for insert to authenticated with check (public.can_write(auth.uid()));
create policy "Writers update batches" on public.dispatch_batches for update to authenticated using (public.can_write(auth.uid()));
create index if not exists dispatch_batches_date_idx on public.dispatch_batches (dispatch_date desc);
create trigger batches_touch before update on public.dispatch_batches for each row execute function public.touch_updated_at();

-- ============ PARCELS ============
create table if not exists public.parcels (
  id uuid primary key default gen_random_uuid(),
  parcel_no text not null unique,
  order_id uuid not null references public.orders(id) on delete cascade,
  courier_id uuid references public.couriers(id),
  dispatch_batch_id uuid references public.dispatch_batches(id) on delete set null,
  tracking_number text,
  cod_amount numeric(12,2) not null default 0,
  item_count integer not null default 1,
  weight_kg numeric(8,2) not null default 0.5,
  courier_charges numeric(12,2) not null default 0,
  status public.parcel_status not null default 'pending',
  payment_status public.payment_status not null default 'unpaid',
  dispatched_at timestamptz,
  expected_delivery_date date,
  delivered_at timestamptz,
  returned_at timestamptz,
  return_received_at timestamptz,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
grant select, insert, update, delete on public.parcels to authenticated;
grant all on public.parcels to service_role;
alter table public.parcels enable row level security;
create policy "Staff read parcels" on public.parcels for select to authenticated using (true);
create policy "Writers insert parcels" on public.parcels for insert to authenticated with check (public.can_write(auth.uid()));
create policy "Writers update parcels" on public.parcels for update to authenticated using (public.can_write(auth.uid()));
create index if not exists parcels_status_idx on public.parcels (status);
create index if not exists parcels_courier_idx on public.parcels (courier_id);
create index if not exists parcels_batch_idx on public.parcels (dispatch_batch_id);
create index if not exists parcels_tracking_idx on public.parcels (tracking_number);
create index if not exists parcels_dispatched_idx on public.parcels (dispatched_at desc);
create trigger parcels_touch before update on public.parcels for each row execute function public.touch_updated_at();

-- ============ STATUS HISTORY ============
create table if not exists public.parcel_status_history (
  id uuid primary key default gen_random_uuid(),
  parcel_id uuid not null references public.parcels(id) on delete cascade,
  from_status public.parcel_status,
  to_status public.parcel_status not null,
  changed_by uuid references auth.users(id),
  changed_by_name text,
  note text,
  created_at timestamptz not null default now()
);
grant select, insert on public.parcel_status_history to authenticated;
grant all on public.parcel_status_history to service_role;
alter table public.parcel_status_history enable row level security;
create policy "Staff read history" on public.parcel_status_history for select to authenticated using (true);
create policy "Writers insert history" on public.parcel_status_history for insert to authenticated with check (public.can_write(auth.uid()));
create index if not exists history_parcel_idx on public.parcel_status_history (parcel_id, created_at);

-- ============ LIFECYCLE PATH HELPER ============
create or replace function public.status_path(_status public.parcel_status)
returns public.parcel_status[] language sql immutable as $$
  select case _status
    when 'pending' then array['pending']::public.parcel_status[]
    when 'cancelled' then array['pending','cancelled']::public.parcel_status[]
    when 'ready_for_dispatch' then array['pending','ready_for_dispatch']::public.parcel_status[]
    when 'dispatched' then array['pending','ready_for_dispatch','dispatched']::public.parcel_status[]
    when 'in_transit' then array['pending','ready_for_dispatch','dispatched','in_transit']::public.parcel_status[]
    when 'out_for_delivery' then array['pending','ready_for_dispatch','dispatched','in_transit','out_for_delivery']::public.parcel_status[]
    when 'delivered' then array['pending','ready_for_dispatch','dispatched','in_transit','out_for_delivery','delivered']::public.parcel_status[]
    when 'delivery_failed' then array['pending','ready_for_dispatch','dispatched','in_transit','out_for_delivery','delivery_failed']::public.parcel_status[]
    when 'returned' then array['pending','ready_for_dispatch','dispatched','in_transit','out_for_delivery','delivery_failed','returned']::public.parcel_status[]
    when 'return_in_transit' then array['pending','ready_for_dispatch','dispatched','in_transit','out_for_delivery','delivery_failed','returned','return_in_transit']::public.parcel_status[]
    when 'return_received' then array['pending','ready_for_dispatch','dispatched','in_transit','out_for_delivery','delivery_failed','returned','return_in_transit','return_received']::public.parcel_status[]
    when 'return_missing' then array['pending','ready_for_dispatch','dispatched','in_transit','out_for_delivery','delivery_failed','returned','return_in_transit','return_missing']::public.parcel_status[]
    else array[_status]::public.parcel_status[]
  end
$$;
grant execute on function public.status_path(public.parcel_status) to authenticated;
-- ===== 0001 =====
-- ===== COURIERS =====
insert into public.couriers (code, name, contact_person, phone, email, address, payment_terms, status, notes) values
 ('TCS','TCS Express','Imran Sheikh','0304-1122334','ops@tcs.example','Plot 12, Korangi Industrial Area, Karachi','Net 15','active','Primary courier for Karachi and Lahore volume.'),
 ('LEO','Leopards Courier','Nadia Aslam','0321-4455667','support@leopards.example','Main Shahrah-e-Faisal, Karachi','Net 30','active','Strong upcountry coverage.'),
 ('MNP','M&P Express','Bilal Haider','0333-7788990','accounts@mulphilog.example','GT Road, Lahore','Net 15','active',null),
 ('TRX','Trax Logistics','Sana Qureshi','0300-2233445','hello@trax.example','DHA Phase 6, Karachi','Net 7','active','Fast metro deliveries, higher charges.'),
 ('PEX','PostEx','Hamza Tariq','0345-6677889','care@postex.example','Gulberg III, Lahore','Net 30','active','COD remittance weekly.'),
 ('RDR','Rider Express','Ayesha Malik','0311-9988776','ops@rider.example','F-10 Markaz, Islamabad','Net 15','inactive','Paused after service quality issues.');

-- ===== DISPATCH BATCHES (last 24 days) =====
insert into public.dispatch_batches (batch_no, courier_id, dispatch_date, status, created_at)
select 'DSP-2026-' || lpad((row_number() over (order by d, c.code))::text, 3, '0'),
       c.id, d::date,
       case when d::date >= current_date - 1 then 'open' else 'closed' end,
       d + interval '9 hours'
from public.couriers c
cross join generate_series(current_date - interval '24 days', current_date, interval '1 day') d
where c.status = 'active' and (c.code in ('TCS','LEO') or random() < 0.55);

-- ===== ORDERS =====
insert into public.orders (order_no, customer_name, customer_phone, customer_address, city, total_amount, created_at)
select
  'ORD-5' || lpad(g::text, 4, '0'),
  (array['Ahmed Khan','Fatima Noor','Usman Ali','Hira Shah','Bilal Ahmed','Zainab Riaz','Hassan Raza','Ayesha Siddiqui','Omar Farooq','Mariam Javed','Danish Iqbal','Sadia Kamal','Tariq Mehmood','Rabia Anwar','Shahzad Hussain','Nimra Baig'])[1 + floor(random()*16)::int],
  '03' || lpad(floor(random()*100000000)::int::text, 8, '0'),
  (array['House 42, Block C','Flat 7, Sunrise Apartments','Shop 15, Main Market','Street 9, Sector F','Plot 221, Phase 4'])[1 + floor(random()*5)::int],
  (array['Karachi','Lahore','Islamabad','Faisalabad','Multan','Peshawar','Rawalpindi','Hyderabad'])[1 + floor(random()*8)::int],
  (1200 + floor(random()*14000))::numeric,
  now() - (floor(random()*25) || ' days')::interval
from generate_series(1, 460) g;

-- ===== PARCELS =====
with picked as (
  select o.id as order_id,
         o.total_amount,
         row_number() over (order by o.created_at, o.id) as rn,
         b.id as batch_id,
         b.courier_id,
         b.dispatch_date,
         random() as r
  from public.orders o
  cross join lateral (
    select db.id, db.courier_id, db.dispatch_date
    from public.dispatch_batches db
    order by random() limit 1
  ) b
),
classified as (
  select picked.*,
    case
      when r < 0.015 then 'pending'
      when r < 0.030 then 'ready_for_dispatch'
      when r < 0.070 then 'dispatched'
      when r < 0.150 then 'in_transit'
      when r < 0.200 then 'out_for_delivery'
      when r < 0.760 then 'delivered'
      when r < 0.790 then 'delivery_failed'
      when r < 0.840 then 'returned'
      when r < 0.910 then 'return_in_transit'
      when r < 0.985 then 'return_received'
      else 'cancelled'
    end::public.parcel_status as st
  from picked
)
insert into public.parcels (
  parcel_no, order_id, courier_id, dispatch_batch_id, tracking_number,
  cod_amount, item_count, weight_kg, courier_charges, status, payment_status,
  dispatched_at, expected_delivery_date, delivered_at, returned_at, return_received_at, created_at
)
select
  'P-' || (10000 + rn)::text,
  order_id,
  case when st in ('pending','ready_for_dispatch') then null else courier_id end,
  case when st in ('pending','ready_for_dispatch') then null else batch_id end,
  case when st in ('pending','ready_for_dispatch') then null
       else upper(substr(md5(order_id::text), 1, 4)) || (100000 + floor(random()*899999))::int::text end,
  total_amount,
  1 + floor(random()*3)::int,
  round((0.3 + random()*4.2)::numeric, 2),
  round((180 + random()*520)::numeric, 0),
  st,
  (array['unpaid','unpaid','partially_paid','paid','disputed'])[1 + floor(random()*5)::int]::public.payment_status,
  case when st in ('pending','ready_for_dispatch') then null else dispatch_date + interval '10 hours' end,
  case when st in ('pending','ready_for_dispatch') then null else dispatch_date + 3 end,
  case when st = 'delivered' then dispatch_date + interval '2 days' + (floor(random()*20) || ' hours')::interval else null end,
  case when st in ('returned','return_in_transit','return_received','return_missing') then dispatch_date + interval '4 days' else null end,
  case when st = 'return_received' then dispatch_date + interval '7 days' else null end,
  case when st in ('pending','ready_for_dispatch') then now() - (floor(random()*2) || ' days')::interval
       else dispatch_date - interval '14 hours' end
from classified;

-- ===== STATUS HISTORY derived from each parcel's lifecycle path =====
insert into public.parcel_status_history (parcel_id, from_status, to_status, changed_by_name, note, created_at)
select p.id, path.prev, path.cur,
  case path.cur
    when 'return_received' then 'Ali Warehouse'
    when 'delivered' then 'Courier Sync'
    when 'dispatched' then 'Ahmed Operations'
    else 'Courier Sync'
  end,
  null,
  p.created_at + ((path.ord - 1) * 9 || ' hours')::interval
from public.parcels p
cross join lateral (
  select ord, cur, lag(cur) over (order by ord) as prev
  from unnest(public.status_path(p.status)) with ordinality as t(cur, ord)
) path;
-- ===== 0002 =====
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
-- ===== 0003 =====
revoke execute on function public.dashboard_summary() from public, anon;
revoke execute on function public.parcel_trends(integer) from public, anon;
revoke execute on function public.courier_performance(date, date) from public, anon;
revoke execute on function public.search_parcels(text, public.parcel_status[], uuid, public.payment_status[], date, date, uuid, integer, integer) from public, anon;
revoke execute on function public.global_search(text) from public, anon;
revoke execute on function public.dispatch_batch_list(uuid, integer, integer) from public, anon;
-- ===== 0004 =====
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
-- ===== 0005 =====
ALTER TABLE public.couriers ADD COLUMN IF NOT EXISTS return_fee numeric NOT NULL DEFAULT 0;

CREATE OR REPLACE FUNCTION public.can_finance(_user_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id
    AND role IN ('super_admin','operations_manager','accounts_staff'))
$$;
GRANT EXECUTE ON FUNCTION public.can_finance(uuid) TO authenticated;

CREATE TABLE public.courier_settlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  settlement_no text NOT NULL UNIQUE,
  courier_id uuid NOT NULL REFERENCES public.couriers(id),
  period_to date NOT NULL,
  parcel_count integer NOT NULL DEFAULT 0,
  cod_collected numeric NOT NULL DEFAULT 0,
  delivery_fees numeric NOT NULL DEFAULT 0,
  return_fees numeric NOT NULL DEFAULT 0,
  deductions numeric NOT NULL DEFAULT 0,
  adjustment numeric NOT NULL DEFAULT 0,
  net_amount numeric NOT NULL DEFAULT 0,
  amount_received numeric NOT NULL DEFAULT 0,
  status public.payment_status NOT NULL DEFAULT 'unpaid',
  notes text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.courier_settlements TO authenticated;
GRANT ALL ON public.courier_settlements TO service_role;
ALTER TABLE public.courier_settlements ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Staff read settlements" ON public.courier_settlements FOR SELECT TO authenticated USING (true);

CREATE TABLE public.settlement_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  settlement_id uuid NOT NULL REFERENCES public.courier_settlements(id),
  amount numeric NOT NULL,
  paid_on date NOT NULL DEFAULT CURRENT_DATE,
  method text,
  reference text,
  created_by uuid,
  created_by_name text,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.settlement_payments TO authenticated;
GRANT ALL ON public.settlement_payments TO service_role;
ALTER TABLE public.settlement_payments ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Staff read settlement payments" ON public.settlement_payments FOR SELECT TO authenticated USING (true);

ALTER TABLE public.parcels ADD COLUMN IF NOT EXISTS settlement_id uuid REFERENCES public.courier_settlements(id);
CREATE INDEX IF NOT EXISTS parcels_settlement_idx ON public.parcels(settlement_id);

CREATE OR REPLACE FUNCTION public.courier_payables()
RETURNS TABLE(courier_id uuid, code text, name text, return_fee numeric,
  delivered_count bigint, cod_collected numeric, delivery_fees numeric,
  return_count bigint, return_fees numeric, missing_count bigint, deductions numeric,
  net_payable numeric, settled_outstanding numeric, open_settlements bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH u AS (
    SELECT p.courier_id,
      count(*) FILTER (WHERE p.status='delivered') dc,
      coalesce(sum(p.cod_amount) FILTER (WHERE p.status='delivered'),0) cod,
      coalesce(sum(p.courier_charges) FILTER (WHERE p.status='delivered'),0) df,
      count(*) FILTER (WHERE p.status='return_received') rc,
      coalesce(sum(p.courier_charges) FILTER (WHERE p.status='return_received'),0) rcharges,
      count(*) FILTER (WHERE p.status='return_missing') mc,
      coalesce(sum(p.cod_amount) FILTER (WHERE p.status='return_missing'),0) ded
    FROM parcels p
    WHERE p.settlement_id IS NULL AND p.courier_id IS NOT NULL
      AND p.status IN ('delivered','return_received','return_missing')
    GROUP BY p.courier_id
  ), s AS (
    SELECT courier_id, sum(net_amount - amount_received) os, count(*) n
    FROM courier_settlements WHERE status <> 'paid' GROUP BY courier_id
  )
  SELECT c.id, c.code, c.name, c.return_fee,
    coalesce(u.dc,0), coalesce(u.cod,0), coalesce(u.df,0),
    coalesce(u.rc,0), coalesce(u.rcharges,0) + coalesce(u.rc,0)*c.return_fee,
    coalesce(u.mc,0), coalesce(u.ded,0),
    coalesce(u.cod,0) - coalesce(u.df,0) - (coalesce(u.rcharges,0) + coalesce(u.rc,0)*c.return_fee) + coalesce(u.ded,0),
    coalesce(s.os,0), coalesce(s.n,0)
  FROM couriers c LEFT JOIN u ON u.courier_id=c.id LEFT JOIN s ON s.courier_id=c.id
  ORDER BY c.name
$$;
GRANT EXECUTE ON FUNCTION public.courier_payables() TO authenticated;

CREATE OR REPLACE FUNCTION public.create_settlement(_courier uuid, _to date, _adjustment numeric DEFAULT 0, _notes text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _id uuid; _no text; _fee numeric; _cnt int; _cod numeric; _df numeric; _rf numeric; _ded numeric; _seq int;
BEGIN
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
GRANT EXECUTE ON FUNCTION public.create_settlement(uuid,date,numeric,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.record_settlement_payment(_settlement uuid, _amount numeric, _date date, _method text DEFAULT NULL, _reference text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s courier_settlements; _new numeric; _st payment_status; _nm text;
BEGIN
  IF NOT public.can_finance(auth.uid()) THEN RAISE EXCEPTION 'You do not have permission to record payments'; END IF;
  IF _amount IS NULL OR _amount <= 0 THEN RAISE EXCEPTION 'Amount must be greater than zero'; END IF;
  SELECT * INTO s FROM courier_settlements WHERE id=_settlement FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Settlement not found'; END IF;
  IF s.status='paid' THEN RAISE EXCEPTION 'Settlement is already fully paid'; END IF;
  _new := s.amount_received + _amount;
  IF _new > s.net_amount + 0.009 THEN RAISE EXCEPTION 'Payment exceeds the remaining balance'; END IF;
  _st := CASE WHEN _new >= s.net_amount - 0.009 THEN 'paid'::payment_status ELSE 'partially_paid'::payment_status END;
  SELECT full_name INTO _nm FROM profiles WHERE id=auth.uid();
  INSERT INTO settlement_payments(settlement_id,amount,paid_on,method,reference,created_by,created_by_name)
  VALUES (_settlement,_amount,coalesce(_date,CURRENT_DATE),_method,_reference,auth.uid(),_nm);
  UPDATE courier_settlements SET amount_received=_new, status=_st, updated_at=now() WHERE id=_settlement;
  UPDATE parcels SET payment_status=_st, updated_at=now() WHERE settlement_id=_settlement;
END $$;
GRANT EXECUTE ON FUNCTION public.record_settlement_payment(uuid,numeric,date,text,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.set_settlement_disputed(_settlement uuid, _note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.can_finance(auth.uid()) THEN RAISE EXCEPTION 'You do not have permission'; END IF;
  UPDATE courier_settlements SET status='disputed', notes=concat_ws(E'\n', notes, 'Dispute: '||_note), updated_at=now()
  WHERE id=_settlement AND status <> 'paid';
  IF NOT FOUND THEN RAISE EXCEPTION 'Settlement not found or already paid'; END IF;
  UPDATE parcels SET payment_status='disputed', updated_at=now() WHERE settlement_id=_settlement;
END $$;
GRANT EXECUTE ON FUNCTION public.set_settlement_disputed(uuid,text) TO authenticated;
-- ===== 0006 =====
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

-- ===== 0007 =====
-- Complaints module + manual tracking number updates.
create table if not exists public.complaints (
  id uuid primary key default gen_random_uuid(),
  parcel_id uuid not null references public.parcels(id) on delete cascade,
  category text not null check (category in ('damaged','lost','delayed','wrong_item','payment','other')),
  description text not null,
  status text not null default 'open' check (status in ('open','resolved')),
  resolution text,
  created_by uuid references auth.users(id),
  created_by_name text,
  resolved_by_name text,
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists complaints_parcel_idx on public.complaints (parcel_id);
create index if not exists complaints_status_idx on public.complaints (status, created_at desc);
grant select on public.complaints to authenticated;
grant all on public.complaints to service_role;
alter table public.complaints enable row level security;
create policy "Staff read complaints" on public.complaints for select to authenticated using (true);

create or replace function public.raise_complaint(_parcel uuid, _category text, _description text)
returns uuid language plpgsql security definer set search_path = public as $$
declare _id uuid; _name text;
begin
  if not public.can_write(auth.uid()) then
    raise exception 'You do not have permission to raise complaints' using errcode = '42501';
  end if;
  if coalesce(trim(_description),'') = '' then raise exception 'Description is required'; end if;
  if not exists (select 1 from public.parcels where id = _parcel) then raise exception 'Parcel not found'; end if;
  select coalesce(full_name, email) into _name from public.profiles where id = auth.uid();
  insert into public.complaints (parcel_id, category, description, created_by, created_by_name)
  values (_parcel, _category, trim(_description), auth.uid(), _name) returning id into _id;
  return _id;
end $$;
revoke execute on function public.raise_complaint(uuid,text,text) from public, anon;
grant execute on function public.raise_complaint(uuid,text,text) to authenticated;

create or replace function public.resolve_complaint(_id uuid, _resolution text)
returns void language plpgsql security definer set search_path = public as $$
declare _name text;
begin
  if not public.can_write(auth.uid()) then
    raise exception 'You do not have permission to resolve complaints' using errcode = '42501';
  end if;
  if coalesce(trim(_resolution),'') = '' then raise exception 'Resolution note is required'; end if;
  select coalesce(full_name, email) into _name from public.profiles where id = auth.uid();
  update public.complaints set status = 'resolved', resolution = trim(_resolution),
    resolved_by_name = _name, resolved_at = now() where id = _id and status = 'open';
  if not found then raise exception 'Complaint not found or already resolved'; end if;
end $$;
revoke execute on function public.resolve_complaint(uuid,text) from public, anon;
grant execute on function public.resolve_complaint(uuid,text) to authenticated;

create or replace function public.set_tracking_number(_parcel uuid, _tracking text)
returns void language plpgsql security definer set search_path = public as $$
declare _old text; _st public.parcel_status; _name text;
begin
  if not public.can_write(auth.uid()) then
    raise exception 'You do not have permission to edit tracking' using errcode = '42501';
  end if;
  if coalesce(trim(_tracking),'') = '' then raise exception 'Tracking number is required'; end if;
  select tracking_number, status into _old, _st from public.parcels where id = _parcel for update;
  if not found then raise exception 'Parcel not found'; end if;
  update public.parcels set tracking_number = trim(_tracking) where id = _parcel;
  select coalesce(full_name, email) into _name from public.profiles where id = auth.uid();
  insert into public.parcel_status_history (parcel_id, from_status, to_status, changed_by, changed_by_name, note)
  values (_parcel, _st, _st, auth.uid(), _name, 'Tracking number changed: ' || coalesce(_old,'none') || ' -> ' || trim(_tracking));
end $$;
revoke execute on function public.set_tracking_number(uuid,text) from public, anon;
grant execute on function public.set_tracking_number(uuid,text) to authenticated;

-- ===== 0008 =====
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

-- ===== 0009 =====
-- Courier money is visible to finance roles only (super_admin, operations_manager, accounts_staff).
drop policy if exists "Staff read settlements" on public.courier_settlements;
drop policy if exists "Finance read settlements" on public.courier_settlements;
create policy "Finance read settlements" on public.courier_settlements for select to authenticated
  using (public.can_finance(auth.uid()));
drop policy if exists "Staff read settlement payments" on public.settlement_payments;
drop policy if exists "Finance read settlement payments" on public.settlement_payments;
create policy "Finance read settlement payments" on public.settlement_payments for select to authenticated
  using (public.can_finance(auth.uid()));

CREATE OR REPLACE FUNCTION public.courier_payables()
RETURNS TABLE(courier_id uuid, code text, name text, return_fee numeric,
  delivered_count bigint, cod_collected numeric, delivery_fees numeric,
  return_count bigint, return_fees numeric, missing_count bigint, deductions numeric,
  net_payable numeric, settled_outstanding numeric, open_settlements bigint)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  WITH u AS (
    SELECT p.courier_id,
      count(*) FILTER (WHERE p.status='delivered') dc,
      coalesce(sum(p.cod_amount) FILTER (WHERE p.status='delivered'),0) cod,
      coalesce(sum(p.courier_charges) FILTER (WHERE p.status='delivered'),0) df,
      count(*) FILTER (WHERE p.status='return_received') rc,
      coalesce(sum(p.courier_charges) FILTER (WHERE p.status='return_received'),0) rcharges,
      count(*) FILTER (WHERE p.status='return_missing') mc,
      coalesce(sum(p.cod_amount) FILTER (WHERE p.status='return_missing'),0) ded
    FROM parcels p
    WHERE p.settlement_id IS NULL AND p.courier_id IS NOT NULL
      AND p.status IN ('delivered','return_received','return_missing')
    GROUP BY p.courier_id
  ), s AS (
    SELECT courier_id, sum(net_amount - amount_received) os, count(*) n
    FROM courier_settlements WHERE status <> 'paid' GROUP BY courier_id
  )
  SELECT c.id, c.code, c.name, c.return_fee,
    coalesce(u.dc,0), coalesce(u.cod,0), coalesce(u.df,0),
    coalesce(u.rc,0), coalesce(u.rcharges,0) + coalesce(u.rc,0)*c.return_fee,
    coalesce(u.mc,0), coalesce(u.ded,0),
    coalesce(u.cod,0) - coalesce(u.df,0) - (coalesce(u.rcharges,0) + coalesce(u.rc,0)*c.return_fee) + coalesce(u.ded,0),
    coalesce(s.os,0), coalesce(s.n,0)
  FROM couriers c LEFT JOIN u ON u.courier_id=c.id LEFT JOIN s ON s.courier_id=c.id
  WHERE public.can_finance(auth.uid())
  ORDER BY c.name
$$;
revoke execute on function public.courier_payables() from public, anon;
grant execute on function public.courier_payables() to authenticated;

-- ===== 0010 =====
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

-- ===== 0011 =====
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

