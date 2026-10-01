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