create schema crm_messaging;
revoke all on schema crm_messaging from public,anon,authenticated;
create table crm_messaging.config(
 singleton boolean primary key default true check(singleton),
 secret uuid not null default gen_random_uuid(), checked timestamptz,
 email boolean not null default false, templates jsonb not null default '[]'
);
insert into crm_messaging.config default values;
create table crm_messaging.campaign(
 id uuid primary key, creator uuid not null, channel text not null check(channel in ('Email','WhatsApp')),
 purpose text not null check(purpose in ('Marketing','Service')),
 subject text not null check(length(subject) between 1 and 150 and subject !~ '[[:cntrl:]]'),
 body text not null check(length(body) between 1 and 4000),
 template jsonb, due timestamptz not null, created timestamptz default now(), cancelled timestamptz
);
create table crm_messaging.delivery(
 id uuid primary key default gen_random_uuid(), campaign uuid not null references crm_messaging.campaign,
 patient uuid not null, destination text not null, state text not null default 'pending',
 claimed timestamptz, provider_id text, unsubscribe uuid default gen_random_uuid() unique,
 unique(campaign,destination)
);
create index crm_pending on crm_messaging.delivery(campaign) where state='pending';
create table crm_messaging.blocked(destination text primary key);
create index crm_preferences on public.crm_records(related,updated_at desc)
 where workspace='nova' and kind='consents';
create function crm_messaging.address(ch text,addr text) returns text language sql immutable set search_path='' as $$
 select case when ch='Email' and trim(addr) ~ '^[^[:space:]@,;<>]+@[^[:space:]@,;<>]+[.][^[:space:]@,;<>]+$' then lower(trim(addr))
 when ch='WhatsApp' and trim(addr) ~ '^[+0-9 ()-]+$' and digits ~ '^(91)?[6-9][0-9]{9}$' then '91'||right(digits,10) end
 from (select regexp_replace(addr,'[^0-9]','','g') digits) d
$$;
create function crm_messaging.allowed(pid uuid,ch text,reason text,dest text) returns boolean language sql stable set search_path='' as $$
 select coalesce((select stage='Granted' and not archived and length(trim(details->>'Evidence'))>0
 and crm_messaging.address(ch,details->>case ch when 'Email' then 'Email' else 'Phone' end)=dest
 from public.crm_records where workspace='nova' and kind='consents' and related='patients:'||pid
 and lower(details->>'Channel')=lower(ch) and lower(details->>'Purpose')=lower(reason)
 order by updated_at desc,id limit 1),false)
 and not exists(select from crm_messaging.blocked where destination=dest)
$$;
create function public.crm_patient_campaign(action text, args jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare ch text:=args->>'channel'; reason text:=args->>'purpose'; cfg crm_messaging.config;
 cid uuid; result jsonb; audience jsonb:=args->'audience'; t jsonb:=args->'template'; n int;
begin
 if not coalesce(public.crm_access('nova',true),false) then raise exception 'Administrator required'; end if;
 select * into cfg from crm_messaging.config;
 if action='history' then
  select jsonb_agg(to_jsonb(x) order by created desc) into result from (
   select c.id,c.subject,c.body,c.template,c.channel,c.purpose,c.created,c.due,c.cancelled,
   count(*) total,count(*) filter(where state='pending') pending,count(*) filter(where state='accepted') accepted,
   count(*) filter(where state='skipped') skipped,count(*) filter(where state='failed') failed,
   count(*) filter(where state='unknown' or (state='sending' and claimed<now()-interval '5 minutes')) uncertain
   from crm_messaging.campaign c join crm_messaging.delivery d on c.id=d.campaign group by c.id order by c.created desc limit 100
  ) x;
  return jsonb_build_object('items',coalesce(result,'[]'),'email',cfg.email,'templates',cfg.templates,'online',coalesce(cfg.checked>now()-interval '15 minutes',false));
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
     (ch='Email' and not cfg.email) or (ch='WhatsApp' and not exists(
       select from jsonb_array_elements(cfg.templates) v where v=t and v->>'body'=args->>'body' and v->>'purpose'=reason))
  then raise exception 'Delivery provider unavailable'; end if;
  if coalesce(jsonb_array_length(audience),0) not between 1 and 500 then raise exception 'Select 1 to 500 recipients'; end if;
  insert into crm_messaging.campaign(id,creator,channel,purpose,subject,body,template,due)
   values(cid,auth.uid(),ch,reason,trim(args->>'subject'),trim(args->>'body'),case when ch='WhatsApp' then t end,coalesce((args->>'due')::timestamptz,now()));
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

create function public.crm_dispatch(action text,args jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare c crm_messaging.campaign; d crm_messaging.delivery; cfg crm_messaging.config;
begin
 if action='unsubscribe' then
  insert into crm_messaging.blocked select destination from crm_messaging.delivery where unsubscribe=(args->>'token')::uuid on conflict do nothing;
  return 'true';
 end if;
 select * into cfg from crm_messaging.config;
 if cfg.secret is distinct from (args->>'secret')::uuid or cfg.secret is null then raise exception 'Unauthorized'; end if;
 if action='ready' then
  update crm_messaging.config set checked=now(),email=(args->>'email')::boolean,templates=args->'templates';
  return 'true';
 elsif action='finish' and args->>'state' in ('accepted','unknown','failed') then
  update crm_messaging.delivery set state=args->>'state',provider_id=args->>'provider' where id=(args->>'id')::uuid and state='sending';
  return to_jsonb(found);
 elsif action='claim' then
  select j.* into c from crm_messaging.campaign j where due<=now() and cancelled is null
   and exists(select from crm_messaging.delivery where campaign=j.id and state='pending')
   order by due limit 1 for update skip locked;
  if not found then return 'null'; end if;
  select * into d from crm_messaging.delivery where campaign=c.id and state='pending' limit 1 for update;
  if not found then return 'null'; end if;
  if not exists(select from public.staff_users where user_id=c.creator and active and role='admin')
   or not exists(select from public.patients where id=d.patient and crm_messaging.address(c.channel,case c.channel when 'Email' then email else mobile end)=d.destination)
   or not crm_messaging.allowed(d.patient,c.channel,c.purpose,d.destination) then
    update crm_messaging.delivery set state='skipped' where id=d.id;
    return '{"skip":true}';
  end if;
  if (c.channel='Email' and not cfg.email) or (c.channel='WhatsApp' and not exists(select from jsonb_array_elements(cfg.templates) v where v=c.template)) then
    update crm_messaging.delivery set state='failed' where id=d.id;
    return '{"skip":true}';
  end if;
  update crm_messaging.delivery set state='sending',claimed=now() where id=d.id;
  return jsonb_build_object('id',d.id,'destination',d.destination,'token',d.unsubscribe,'channel',c.channel,'subject',c.subject,'body',c.body,'template',c.template);
 end if;
 raise exception 'Invalid action';
end $$;
revoke all on function public.crm_dispatch(text,jsonb) from public,anon,authenticated;
grant execute on function public.crm_dispatch(text,jsonb) to service_role;
