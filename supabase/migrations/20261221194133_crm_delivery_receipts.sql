-- Provider acceptance is separate from subsequent delivery and engagement.
alter table crm_messaging.delivery
 add column open_key uuid unique,
 add column delivered_at timestamptz,
 add column engaged_at timestamptz,
 add column bounced_at timestamptz,
 add column undelivered_at timestamptz,
 add column checked_at timestamptz,
 add column check_failed boolean not null default false,
 add column check_after timestamptz default now();
create index crm_receipts_due on crm_messaging.delivery(check_after) where state='accepted' and provider_id is not null;

create function public.crm_receipts(action text,args jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare batch jsonb; d crm_messaging.delivery; ch text; event text:=args->>'event'; stamp timestamptz:=clock_timestamp();
begin
 if action='open' then
   -- An opaque, attempt-specific capability. Opening an image never confirms delivery.
   update crm_messaging.delivery j set engaged_at=stamp from crm_messaging.campaign c
   where j.campaign=c.id and c.channel='Email' and j.open_key=(args->>'key')::uuid
     and j.state in ('sending','accepted') and j.engaged_at is null and j.bounced_at is null and j.undelivered_at is null
     and j.claimed>stamp-interval '30 days';
   return 'true';
 end if;
 perform public.crm_dispatch('authorize',args);
 if action='poll' then
  with due as (
   select j.id,c.channel from crm_messaging.delivery j join crm_messaging.campaign c on j.campaign=c.id
   where j.state='accepted' and j.provider_id is not null and j.check_after<=stamp
    and j.claimed>stamp-interval '30 days'
   order by j.check_after,j.id limit 10 for update of j skip locked
  ), leased as (
   update crm_messaging.delivery j set check_after=stamp+interval '3 minutes'
   from due where due.id=j.id returning j.id,j.provider_id,j.revision,due.channel
  ) select jsonb_agg(to_jsonb(leased)) into batch from leased;
  return coalesce(batch,'[]');
 elsif action='record' then
  select * into d from crm_messaging.delivery where id=(args->>'id')::uuid
   and revision=(args->>'revision')::int and provider_id=args->>'provider_id' and state='accepted'
   and bounced_at is null and undelivered_at is null for update;
  if not found then return 'false'; end if;
  select channel into ch from crm_messaging.campaign where id=d.campaign;
  if event is null or event not in ('waiting','delivered','opened','read','bounced','undelivered','unavailable')
   or (event in ('opened','bounced') and ch<>'Email') or (event='read' and ch<>'WhatsApp') then
    raise exception 'Unexpected receipt';
  end if;
  update crm_messaging.delivery set
   delivered_at=case when event in ('delivered','read') then coalesce(d.delivered_at,stamp) else d.delivered_at end,
   engaged_at=case when event in ('opened','read') then coalesce(d.engaged_at,stamp) else d.engaged_at end,
   bounced_at=case when event='bounced' then stamp end,
   undelivered_at=case when event='undelivered' then stamp end,
   checked_at=stamp,check_failed=event='unavailable',
   check_after=case
    when event in ('bounced','undelivered','read') or (ch='WhatsApp' and d.engaged_at is not null) then null
    when event='unavailable' then stamp+interval '10 minutes'
    when stamp-d.claimed<interval '30 minutes' then stamp+interval '1 minute'
    when stamp-d.claimed<interval '6 hours' then stamp+interval '10 minutes'
    when stamp-d.claimed<interval '2 days' then stamp+interval '1 hour'
    else stamp+interval '12 hours' end
   where id=d.id;
  return 'true';
 end if;
 raise exception 'Invalid action';
end $$;
revoke all on function public.crm_receipts(text,jsonb) from public,anon,authenticated;
grant execute on function public.crm_receipts(text,jsonb) to service_role;

create or replace function public.crm_campaign_recipients(campaign_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare rows_json jsonb;
begin
 if not coalesce(public.crm_access('nova'),false) then raise exception 'Active staff required' using errcode='42501'; end if;
 select jsonb_agg(jsonb_build_object(
   'id',d.id,'name',coalesce(nullif(trim(p.full_name),''),'Patient unavailable'),
   'contact',case when c.channel='Email' then left(d.destination,1)||'…@'||split_part(d.destination,'@',2) else '•••• '||right(d.destination,4) end,
   'state',case when d.state='sending' and d.claimed<now()-interval '5 minutes' then 'unknown' else d.state end,
   'delivered',d.delivered_at,'engaged',d.engaged_at,'bounced',d.bounced_at,'undelivered',d.undelivered_at,
   'checked',d.checked_at,'check_failed',d.check_failed,
   'reason',d.reason,'attempted',d.claimed,'resolved',d.resolved,'revision',d.revision,
   'blocked',case when d.state='failed' then crm_messaging.ineligible(c,d) end,
   'history',coalesce((select jsonb_agg(jsonb_build_object('attempted',r.claimed,'reason',r.reason,'requested',r.requested_at) order by r.revision desc)
      from crm_messaging.retries r where r.delivery=d.id),'[]'::jsonb)
 ) order by p.full_name,d.id) into rows_json
 from crm_messaging.delivery d join crm_messaging.campaign c on c.id=d.campaign
 left join public.patients p on p.id=d.patient where c.id=campaign_id;
 return coalesce(rows_json,'[]');
end $$;

create or replace function public.crm_retry_campaign(campaign_id uuid, failures jsonb) returns integer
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
  update crm_messaging.delivery set state='pending',revision=revision+1,open_key=null,engaged_at=null,claimed=null,resolved=null,reason=null,provider_id=null where id=d.id;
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
    count(*) filter(where d.state='accepted' and d.delivered_at is not null) delivered,
    count(*) filter(where d.state='accepted' and d.engaged_at is not null) engaged,
    count(*) filter(where d.bounced_at is not null) bounced,
    count(*) filter(where d.undelivered_at is not null) undelivered,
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
  update crm_messaging.delivery set state='sending',claimed=clock_timestamp(),
    open_key=case when c.channel='Email' then gen_random_uuid() end,check_after=clock_timestamp()
    where id=d.id returning * into d;
  return jsonb_build_object('id',d.id,'revision',d.revision,'open_key',d.open_key,'destination',d.destination,'token',d.unsubscribe,'channel',c.channel,'subject',c.subject,'body',c.body);
 end if;
 raise exception 'Invalid action';
end $$;
revoke all on function public.crm_dispatch(text,jsonb) from public,anon,authenticated;
grant execute on function public.crm_dispatch(text,jsonb) to service_role;
