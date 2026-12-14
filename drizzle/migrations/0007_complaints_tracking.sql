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
