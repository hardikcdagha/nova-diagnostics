alter table crm_messaging.delivery add column reason text, add column revision integer not null default 0,
 add column resolved timestamptz;
-- Preserve each rejected reservation when the delivery returns to the queue.
create table crm_messaging.retries(
 delivery uuid references crm_messaging.delivery not null, revision integer not null,
 claimed timestamptz, resolved timestamptz, reason text,
 requested_by uuid not null, requested_at timestamptz default clock_timestamp(),
 primary key(delivery,revision)
);
create index crm_retry_time on crm_messaging.retries(claimed);
create view crm_messaging.wa_attempts as
 select d.claimed from crm_messaging.delivery d join crm_messaging.campaign c on c.id=d.campaign
 where c.channel='WhatsApp' and d.claimed is not null
 union all
 select r.claimed from crm_messaging.retries r join crm_messaging.delivery d on d.id=r.delivery
 join crm_messaging.campaign c on c.id=d.campaign where c.channel='WhatsApp' and r.claimed is not null;

create or replace function crm_messaging.whatsapp_available(at_time timestamptz) returns boolean
language sql stable set search_path='' as $$
 select count(*) < 50 and coalesce(max(claimed) <= at_time - interval '10 minutes',true)
 from crm_messaging.wa_attempts where claimed>at_time-interval '24 hours'
$$;

create function crm_messaging.ineligible(c crm_messaging.campaign,d crm_messaging.delivery)
 returns text language sql stable set search_path='' as $$
 select case
 when c.cancelled is not null then 'Campaign cancelled'
 when not exists(select from public.staff_users where user_id=c.creator and active and role='admin') then 'Campaign owner is no longer an active administrator'
 when not exists(select from public.patients where id=d.patient and crm_messaging.address(c.channel,case c.channel when 'Email' then email else mobile end)=d.destination) then 'Patient contact details changed or are unavailable'
 when not crm_messaging.allowed(d.patient,c.channel,c.purpose,d.destination) then 'No current consent or recipient unsubscribed'
 end
$$;
revoke all on function crm_messaging.ineligible(crm_messaging.campaign,crm_messaging.delivery) from public,anon,authenticated;

create function public.crm_campaign_recipients(campaign_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare rows_json jsonb;
begin
 if not coalesce(public.crm_access('nova'),false) then raise exception 'Active staff required' using errcode='42501'; end if;
 select jsonb_agg(jsonb_build_object(
   'id',d.id,'name',coalesce(nullif(trim(p.full_name),''),'Patient unavailable'),
   'contact',case when c.channel='Email' then left(d.destination,1)||'…@'||split_part(d.destination,'@',2) else '•••• '||right(d.destination,4) end,
   'state',case when d.state='sending' and d.claimed<now()-interval '5 minutes' then 'unknown' else d.state end,
   'reason',d.reason,'attempted',d.claimed,'resolved',d.resolved,'revision',d.revision,
   'blocked',case when d.state='failed' then crm_messaging.ineligible(c,d) end,
   'history',coalesce((select jsonb_agg(jsonb_build_object('attempted',r.claimed,'reason',r.reason,'requested',r.requested_at) order by r.revision desc)
      from crm_messaging.retries r where r.delivery=d.id),'[]'::jsonb)
 ) order by p.full_name,d.id) into rows_json
 from crm_messaging.delivery d join crm_messaging.campaign c on c.id=d.campaign
 left join public.patients p on p.id=d.patient where c.id=campaign_id;
 return coalesce(rows_json,'[]');
end $$;

create function public.crm_retry_campaign(campaign_id uuid, failures jsonb) returns integer
language plpgsql security definer set search_path='' as $$
declare c crm_messaging.campaign; d crm_messaging.delivery; n integer:=0;
begin
 if not coalesce(public.crm_access('nova'),false) then raise exception 'Active staff required' using errcode='42501'; end if;
 if coalesce(jsonb_array_length(failures),0) not between 1 and 500 then raise exception 'Select failed recipients'; end if;
 select * into c from crm_messaging.campaign where id=campaign_id and cancelled is null for update;
 if not found then return 0; end if;
 for d in select j.* from crm_messaging.delivery j where j.campaign=c.id and j.state='failed'
   and exists(select from jsonb_to_recordset(failures) f(id uuid, revision int) where f.id=j.id and f.revision=j.revision)
   order by j.id for update loop
  if crm_messaging.ineligible(c,d) is not null then continue; end if;
  insert into crm_messaging.retries(delivery,revision,claimed,resolved,reason,requested_by)
    values(d.id,d.revision,d.claimed,d.resolved,d.reason,auth.uid());
  update crm_messaging.delivery set state='pending',revision=revision+1,claimed=null,resolved=null,reason=null,provider_id=null where id=d.id;
  n:=n+1;
 end loop;
 return n;
end $$;
revoke all on function public.crm_campaign_recipients(uuid),public.crm_retry_campaign(uuid,jsonb) from public,anon;
grant execute on function public.crm_campaign_recipients(uuid),public.crm_retry_campaign(uuid,jsonb) to authenticated;

create or replace function public.crm_campaign_status() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
 cfg crm_messaging.config;
 manager boolean;
 stamp timestamptz:=statement_timestamp();
 hold text;
 items jsonb;
 channels jsonb;
begin
 if not coalesce(public.crm_access('nova'),false) then raise exception 'Active staff required' using errcode='42501'; end if;
 manager:=coalesce(public.crm_access('nova',true),false);
 select * into cfg from crm_messaging.config where singleton;
 hold:=crm_messaging.email_hold(stamp);

 -- Keep every active campaign in dispatch order, including scheduled work beyond
 -- the history page, so other campaigns ahead of a job count toward its ETA.
 with stats as (
   select c.id,c.subject,c.channel,c.created,c.due,c.cancelled,
    count(*) total,
    count(*) filter(where d.state='pending') pending,
    count(*) filter(where d.state='accepted') accepted,
    count(*) filter(where d.state='failed') failed,
    count(*) filter(where d.state='skipped') skipped,
    count(*) filter(where d.state='cancelled') stopped,
    count(*) filter(where d.state='sending' and d.claimed>=stamp-interval '5 minutes') sending,
    count(*) filter(where d.state='unknown' or (d.state='sending' and d.claimed<stamp-interval '5 minutes')) uncertain
   from crm_messaging.campaign c join crm_messaging.delivery d on d.campaign=c.id group by c.id
 ), recent as (
   select * from stats where pending+sending=0 order by created desc,id limit 100
 ), visible as (
   select * from stats where pending+sending>0 union all select * from recent
 )
 select jsonb_agg(to_jsonb(v) || case when manager then jsonb_build_object('purpose',c.purpose,'body',c.body) else '{}'::jsonb end
   order by (v.pending+v.sending>0) desc,case when v.pending+v.sending>0 then v.due end,
     case when v.pending+v.sending>0 then v.created end,v.created desc,v.id)
 into items from visible v join crm_messaging.campaign c on c.id=v.id;

 with attempts as (
   select 'Email' channel,reserved as ts from crm_messaging.email_attempts where reserved>stamp-interval '720 hours'
   union all
   select 'WhatsApp',claimed from crm_messaging.wa_attempts where claimed>stamp-interval '24 hours'
 ), totals as (
   select c.channel,count(*) filter(where state='accepted' and claimed>stamp-interval '24 hours') sent,
    count(*) filter(where state='pending') pending
   from crm_messaging.campaign c join crm_messaging.delivery d on d.campaign=c.id group by c.channel
 )
 select jsonb_object_agg(x.ch,jsonb_build_object(
   'sent',coalesce(t.sent,0),'pending',coalesce(t.pending,0),
   'daily',x.daily,'monthly',x.monthly,'gap',x.gap,
   'attempts',coalesce((select jsonb_agg(ts order by ts) from attempts where channel=x.ch),'[]'::jsonb)))
 into channels from (values ('Email',20,500,5),('WhatsApp',50,null,10)) x(ch,daily,monthly,gap)
 left join totals t on t.channel=x.ch;

 return jsonb_build_object('items',coalesce(items,'[]'),'channels',channels,'as_of',stamp,
   'email',cfg.email,'whatsapp',cfg.whatsapp,'email_hold',hold,
   'online',coalesce(cfg.checked>stamp-interval '15 minutes',false),
   'checked',cfg.checked,'provider',case when cfg.checked>=stamp-interval '7 minutes' and cfg.email_usage->>'status'='200'
    then jsonb_build_object('daily',cfg.email_usage->'daily','monthly',cfg.email_usage->'monthly') end);
end $$;
revoke all on function public.crm_campaign_status() from public,anon;
grant execute on function public.crm_campaign_status() to authenticated;

create or replace function public.crm_dispatch(action text,args jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare why text; c crm_messaging.campaign; d crm_messaging.delivery; cfg crm_messaging.config; wa_slot boolean; mail_slot boolean;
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
  update crm_messaging.delivery set state=args->>'state',provider_id=args->>'provider',
    reason=left(args->>'reason',240),resolved=clock_timestamp()
   where id=(args->>'id')::uuid and state='sending' and revision=coalesce((args->>'revision')::integer,0);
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
  why:=crm_messaging.ineligible(c,d);
  if why is not null then
    update crm_messaging.delivery set state='skipped',reason=why,resolved=clock_timestamp() where id=d.id;
    return '{"skip":true}';
  end if;
  if c.channel='Email' then insert into crm_messaging.email_attempts default values; end if;
  update crm_messaging.delivery set state='sending',claimed=clock_timestamp() where id=d.id;
  return jsonb_build_object('id',d.id,'revision',d.revision,'destination',d.destination,'token',d.unsubscribe,'channel',c.channel,'subject',c.subject,'body',c.body);
 end if;
 raise exception 'Invalid action';
end $$;
revoke all on function public.crm_dispatch(text,jsonb) from public,anon,authenticated;
grant execute on function public.crm_dispatch(text,jsonb) to service_role;
