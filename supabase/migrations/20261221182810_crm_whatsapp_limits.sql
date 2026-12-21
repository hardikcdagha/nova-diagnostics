-- Count all reserved attempts, including failures and uncertain outcomes.
create index crm_attempt_time on crm_messaging.delivery(claimed desc) where claimed is not null;
create function crm_messaging.whatsapp_available(at_time timestamptz) returns boolean
language sql stable set search_path='' as $$
 select count(*) < 50 and coalesce(max(d.claimed) <= at_time - interval '10 minutes',true)
 from crm_messaging.delivery d join crm_messaging.campaign c on c.id=d.campaign
 where c.channel='WhatsApp' and d.claimed > at_time - interval '24 hours'
$$;
revoke all on function crm_messaging.whatsapp_available(timestamptz) from public,anon,authenticated;

create or replace function public.crm_dispatch(action text,args jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare c crm_messaging.campaign; d crm_messaging.delivery; cfg crm_messaging.config; wa_slot boolean;
begin
 if action='unsubscribe' then
  insert into crm_messaging.blocked select destination from crm_messaging.delivery where unsubscribe=(args->>'token')::uuid on conflict do nothing;
  return 'true';
 end if;
 select * into cfg from crm_messaging.config;
 if cfg.secret is distinct from (args->>'secret')::uuid or cfg.secret is null then raise exception 'Unauthorized'; end if;
 if action='authorize' then return 'true'; end if;
 if action='ready' then
  update crm_messaging.config set checked=now(),email=(args->>'email')::boolean,whatsapp=coalesce((args->>'whatsapp')::boolean,false) where singleton;
  return 'true';
 elsif action='finish' and args->>'state' in ('accepted','unknown','failed') then
  update crm_messaging.delivery set state=args->>'state',provider_id=args->>'provider' where id=(args->>'id')::uuid and state='sending';
  return to_jsonb(found);
 elsif action='claim' then
  -- Serialize all workers before reading the rolling count. Use a fresh snapshot after waiting.
  select * into cfg from crm_messaging.config where singleton for update;
  wa_slot:=cfg.whatsapp and crm_messaging.whatsapp_available(clock_timestamp());
  select j.* into c from crm_messaging.campaign j where due<=now() and cancelled is null
   and ((j.channel='Email' and cfg.email) or (j.channel='WhatsApp' and wa_slot and j.template is null))
   and exists(select from crm_messaging.delivery where campaign=j.id and state='pending')
   order by due,created,id limit 1 for update skip locked;
  if not found then return 'null'; end if;
  select * into d from crm_messaging.delivery where campaign=c.id and state='pending' limit 1 for update;
  if not found then return 'null'; end if;
  if not exists(select from public.staff_users where user_id=c.creator and active and role='admin')
   or not exists(select from public.patients where id=d.patient and crm_messaging.address(c.channel,case c.channel when 'Email' then email else mobile end)=d.destination)
   or not crm_messaging.allowed(d.patient,c.channel,c.purpose,d.destination) then
    update crm_messaging.delivery set state='skipped' where id=d.id;
    return '{"skip":true}';
  end if;
  update crm_messaging.delivery set state='sending',claimed=clock_timestamp() where id=d.id;
  return jsonb_build_object('id',d.id,'destination',d.destination,'token',d.unsubscribe,'channel',c.channel,'subject',c.subject,'body',c.body);
 end if;
 raise exception 'Invalid action';
end $$;
revoke all on function public.crm_dispatch(text,jsonb) from public,anon,authenticated;
grant execute on function public.crm_dispatch(text,jsonb) to service_role;

create or replace function crm_messaging.tick() returns void language plpgsql set search_path='' as $$
begin
 perform net.http_post(
 url:='https://ciljgpxxlbowiicopmdk.supabase.co/functions/v1/crm-dispatch',
 headers:=jsonb_build_object('x-crm-dispatch',secret::text),body:='{}'::jsonb,timeout_milliseconds:=55000)
 from crm_messaging.config where checked is null or checked<now()-interval '5 minutes'
 or exists(select from crm_messaging.campaign c join crm_messaging.delivery d on d.campaign=c.id where d.state='pending' and c.due<=now() and c.cancelled is null
   and (c.channel='Email' or crm_messaging.whatsapp_available(now())));
end $$;
revoke all on function crm_messaging.tick() from public,anon,authenticated;
