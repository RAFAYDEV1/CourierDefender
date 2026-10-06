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