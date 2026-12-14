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