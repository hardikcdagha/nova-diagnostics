create or replace function public.crm_dispatch(action text,args jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare c crm_messaging.campaign; d crm_messaging.delivery; cfg crm_messaging.config;
begin
 if action='unsubscribe' then
  insert into crm_messaging.blocked select destination from crm_messaging.delivery where unsubscribe=(args->>'token')::uuid on conflict do nothing;
  return 'true';
 end if;
 select * into cfg from crm_messaging.config;
 if cfg.secret is distinct from (args->>'secret')::uuid or cfg.secret is null then raise exception 'Unauthorized'; end if;
 if action='ready' then
  update crm_messaging.config set checked=now(),email=(args->>'email')::boolean,templates=args->'templates' where singleton;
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
