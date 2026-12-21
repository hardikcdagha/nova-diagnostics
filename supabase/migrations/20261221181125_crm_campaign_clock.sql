create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
create function crm_messaging.tick() returns void language plpgsql set search_path='' as $$
begin
 perform net.http_post(
 url:='https://ciljgpxxlbowiicopmdk.supabase.co/functions/v1/crm-dispatch',
 headers:=jsonb_build_object('x-crm-dispatch',secret::text),body:='{}'::jsonb,timeout_milliseconds:=55000)
 from crm_messaging.config where checked is null or checked<now()-interval '5 minutes'
 or exists(select from crm_messaging.campaign c join crm_messaging.delivery d on d.campaign=c.id where d.state='pending' and c.due<=now() and c.cancelled is null);
end $$;
revoke all on function crm_messaging.tick() from public,anon,authenticated;
select cron.schedule('nova-crm-patient-campaigns','* * * * *','select crm_messaging.tick()');
