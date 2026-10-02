revoke execute on function public.dashboard_summary() from public, anon;
revoke execute on function public.parcel_trends(integer) from public, anon;
revoke execute on function public.courier_performance(date, date) from public, anon;
revoke execute on function public.search_parcels(text, public.parcel_status[], uuid, public.payment_status[], date, date, uuid, integer, integer) from public, anon;
revoke execute on function public.global_search(text) from public, anon;
revoke execute on function public.dispatch_batch_list(uuid, integer, integer) from public, anon;