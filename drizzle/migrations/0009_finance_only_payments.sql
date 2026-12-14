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
