-- Shared only by CRM campaigns. No triggers on clinical mail or staff mail services.
alter table crm_messaging.config add column email_usage jsonb;
create table crm_messaging.email_attempts(reserved timestamptz not null default clock_timestamp());
create index crm_email_attempt_time on crm_messaging.email_attempts(reserved);
insert into crm_messaging.email_attempts(reserved)
 select d.claimed from crm_messaging.delivery d join crm_messaging.campaign c on c.id=d.campaign
 where c.channel='Email' and d.claimed>now()-interval '720 hours';
insert into crm_messaging.email_attempts(reserved)
 select h.happened_at from public.crm_history h join public.crm_records r on r.workspace=h.workspace and r.id=h.record_id
 where r.workspace='nova' and r.kind='calls' and r.details ? 'Campaign ID' and h.stage='Sending'
 and h.prior_stage='Draft' and h.happened_at>now()-interval '720 hours';

create function crm_messaging.email_hold(at_time timestamptz) returns text
language plpgsql stable set search_path='' as $$
declare u jsonb; refreshed timestamptz; recent int; monthly int; latest timestamptz;
begin
 select email_usage,checked into u,refreshed from crm_messaging.config where singleton;
 if refreshed is null or refreshed<at_time-interval '7 minutes' or u->>'status' is distinct from '200'
   or u#>>'{daily,used}' is null or u#>>'{monthly,used}' is null
   or u#>'{daily,limit}' is null or u#>'{monthly,limit}' is null then
   return 'Waiting for a current email quota check';
 end if;
 if (u#>>'{daily,limit}')::bigint-(u#>>'{daily,used}')::bigint<=75
 or (u#>>'{monthly,limit}')::bigint-(u#>>'{monthly,used}')::bigint<=2250 then
   return 'Capacity reserved for reports and essential email';
 end if;
 select count(*) filter(where reserved>at_time-interval '24 hours'),count(*),max(reserved)
 into recent,monthly,latest from crm_messaging.email_attempts where reserved>at_time-interval '720 hours';
 if monthly>=500 then return '30-day campaign limit reached'; end if;
 if recent>=20 then return '24-hour campaign limit reached'; end if;
 if latest>at_time-interval '5 minutes' then return 'Waiting for the five-minute sending interval'; end if;
 if latest>=refreshed then return 'Waiting for an updated email quota'; end if;
 return null;
end $$;
revoke all on function crm_messaging.email_hold(timestamptz) from public,anon,authenticated;

-- Individually approved contact campaign drafts share the patient campaign budget.
create function crm_messaging.reserve_contact_email() returns trigger language plpgsql security definer set search_path='' as $$
declare reason text;
begin
 perform 1 from crm_messaging.config where singleton for update;
 reason:=crm_messaging.email_hold(clock_timestamp());
 if reason is not null then raise exception 'Campaign paused. %',reason; end if;
 insert into crm_messaging.email_attempts default values;
 return new;
end $$;
revoke all on function crm_messaging.reserve_contact_email() from public,anon,authenticated;
create trigger reserve_contact_email before update of stage on public.crm_records for each row
 when (old.workspace='nova' and old.kind='calls' and old.stage='Draft' and new.stage='Sending' and old.details ? 'Campaign ID' and old.details->>'Channel'='Email')
 execute function crm_messaging.reserve_contact_email();

create or replace function public.crm_patient_campaign(action text, args jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare ch text:=args->>'channel'; reason text:=args->>'purpose'; cfg crm_messaging.config;
 cid uuid; result jsonb; audience jsonb:=args->'audience'; n int;
begin
 if not coalesce(public.crm_access('nova',true),false) then raise exception 'Administrator required'; end if;
 select * into cfg from crm_messaging.config;
 if action='history' then
  select jsonb_agg(to_jsonb(x) order by created desc) into result from (
   select c.id,c.subject,c.body,c.channel,c.purpose,c.created,c.due,c.cancelled,
   count(*) total,count(*) filter(where state='pending') pending,count(*) filter(where state='accepted') accepted,
   count(*) filter(where state='skipped') skipped,count(*) filter(where state='failed') failed,
   count(*) filter(where state='unknown' or (state='sending' and claimed<now()-interval '5 minutes')) uncertain
   from crm_messaging.campaign c join crm_messaging.delivery d on c.id=d.campaign group by c.id order by c.created desc limit 100
  ) x;
  return jsonb_build_object('items',coalesce(result,'[]'),'email',cfg.email,'email_hold',crm_messaging.email_hold(clock_timestamp()),'whatsapp',cfg.whatsapp,'online',coalesce(cfg.checked>now()-interval '15 minutes',false));
 elsif action='cancel' then
  update crm_messaging.campaign set cancelled=now() where id=(args->>'id')::uuid and cancelled is null;
  update crm_messaging.delivery set state='cancelled' where campaign=(args->>'id')::uuid and state='pending';
  return 'true';
 end if;
 if ch not in ('Email','WhatsApp') or reason not in ('Service','Marketing') then raise exception 'Invalid channel or purpose'; end if;
 if action='patients' then
  select jsonb_agg(to_jsonb(x)||jsonb_build_object('eligible',crm_messaging.allowed(id,ch,reason,destination))) into result from (
   select id,full_name,crm_messaging.address(ch,case ch when 'Email' then email else mobile end) destination
   from public.patients where strpos(lower(concat_ws(' ',full_name,mobile,email)),lower(coalesce(args->>'search','')))>0
   order by full_name,id limit 31 offset greatest(0,(args->>'offset')::int)
  ) x;
  return coalesce(result,'[]');
 elsif action='schedule' then
  cid:=(args->>'id')::uuid;
  if exists(select from crm_messaging.campaign where id=cid and creator=auth.uid()) then return to_jsonb(cid); end if;
  if cfg.checked is null or cfg.checked<now()-interval '15 minutes' or
     (ch='Email' and not cfg.email) or (ch='WhatsApp' and not cfg.whatsapp)
  then raise exception 'Delivery provider unavailable'; end if;
  if coalesce(jsonb_array_length(audience),0) not between 1 and 500 then raise exception 'Select 1 to 500 recipients'; end if;
  insert into crm_messaging.campaign(id,creator,channel,purpose,subject,body,due)
   values(cid,auth.uid(),ch,reason,trim(args->>'subject'),trim(args->>'body'),coalesce((args->>'due')::timestamptz,now()));
  insert into crm_messaging.delivery(campaign,patient,destination)
   select cid,p.id,a.destination from jsonb_to_recordset(audience) a(id uuid,destination text)
   join public.patients p on p.id=a.id
   where a.destination=crm_messaging.address(ch,case ch when 'Email' then p.email else p.mobile end)
    and crm_messaging.allowed(p.id,ch,reason,a.destination) on conflict do nothing;
  get diagnostics n=row_count;
  if n<>jsonb_array_length(audience) then raise exception 'Refresh selection. Duplicate address or consent changed'; end if;
  return to_jsonb(cid);
 end if;
 raise exception 'Unknown campaign action';
end $$;
revoke all on function public.crm_patient_campaign(text,jsonb) from public,anon;
grant execute on function public.crm_patient_campaign(text,jsonb) to authenticated;

create or replace function public.crm_dispatch(action text,args jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare c crm_messaging.campaign; d crm_messaging.delivery; cfg crm_messaging.config; wa_slot boolean; mail_slot boolean;
begin
 if action='unsubscribe' then
  insert into crm_messaging.blocked select destination from crm_messaging.delivery where unsubscribe=(args->>'token')::uuid on conflict do nothing;
  return 'true';
 end if;
 select * into cfg from crm_messaging.config;
 if cfg.secret is distinct from (args->>'secret')::uuid or cfg.secret is null then raise exception 'Unauthorized'; end if;
 if action='authorize' then return 'true'; end if;
 if action='ready' then
  update crm_messaging.config set checked=clock_timestamp(),email_usage=args->'usage',email=(args->>'email')::boolean,whatsapp=coalesce((args->>'whatsapp')::boolean,false) where singleton;
  return 'true';
 elsif action='finish' and args->>'state' in ('accepted','unknown','failed') then
  update crm_messaging.delivery set state=args->>'state',provider_id=args->>'provider' where id=(args->>'id')::uuid and state='sending';
  return to_jsonb(found);
 elsif action='claim' then
  -- Serialize all workers before reading the rolling count. Use a fresh snapshot after waiting.
  select * into cfg from crm_messaging.config where singleton for update;
  mail_slot:=cfg.email and crm_messaging.email_hold(clock_timestamp()) is null;
  wa_slot:=cfg.whatsapp and crm_messaging.whatsapp_available(clock_timestamp());
  select j.* into c from crm_messaging.campaign j where due<=now() and cancelled is null
   and ((j.channel='Email' and mail_slot) or (j.channel='WhatsApp' and wa_slot and j.template is null))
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
  if c.channel='Email' then insert into crm_messaging.email_attempts default values; end if;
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
   and ((c.channel='Email' and crm_messaging.email_hold(now()) is null)
     or (c.channel='WhatsApp' and crm_messaging.whatsapp_available(now()))));
end $$;
revoke all on function crm_messaging.tick() from public,anon,authenticated;
