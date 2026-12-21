create function crm_messaging.poll_receipts() returns void language plpgsql set search_path='' as $$
begin
 perform net.http_post(
 url:='https://ciljgpxxlbowiicopmdk.supabase.co/functions/v1/crm-receipts',
 headers:=jsonb_build_object('x-crm-dispatch',secret::text),body:='{}'::jsonb,timeout_milliseconds:=55000)
 from crm_messaging.config where exists(
  select from crm_messaging.delivery where state='accepted' and provider_id is not null
   and check_after<=now() and claimed>now()-interval '30 days');
end $$;
revoke all on function crm_messaging.poll_receipts() from public,anon,authenticated;
select cron.schedule('nova-crm-receipts','* * * * *','select crm_messaging.poll_receipts()');
