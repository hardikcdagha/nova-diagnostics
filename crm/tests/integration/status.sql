begin;
set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000001"}';
update crm_messaging.config set checked=now(),whatsapp=true,email=true,email_usage='{"status":200,"daily":{"used":4,"limit":100},"monthly":{"used":6,"limit":3000}}' where singleton;
insert into crm_messaging.email_attempts values(now()),(now()-interval '2 days');
insert into crm_messaging.campaign(id,creator,channel,purpose,subject,body,due)
 select gen_random_uuid(),auth.uid(),ch,'Marketing','Example '||ch,'private message',now()
 from (values('Email'),('WhatsApp')) v(ch);
insert into crm_messaging.delivery(campaign,patient,destination,state,claimed)
 select id,gen_random_uuid(),s||'@example.invalid',s,case when s in ('pending','cancelled','skipped') then null else now() end
 from crm_messaging.campaign cross join unnest(array['accepted','pending','sending','cancelled','skipped','failed','unknown']) s;
do $$
declare summary jsonb;
begin
 set local role authenticated;
 summary:=crm_campaign_status();
 assert summary->'items' @> '[{"body":"private message","accepted":1,"sending":1,"pending":1,"failed":1,"stopped":1,"uncertain":1,"skipped":1}]';
 assert jsonb_array_length(summary#>'{channels,Email,attempts}')=2;
 assert jsonb_array_length(summary#>'{channels,WhatsApp,attempts}')=4;
 assert summary#>>'{channels,WhatsApp,sent}'='1';
 assert summary#>>'{provider,daily,used}'='4';
 reset role;
 update public.staff_users set role='staff' where user_id=auth.uid();
 set local role authenticated;
 summary:=crm_campaign_status();
 assert summary#>>'{channels,Email,pending}'='1';
 assert summary::text not like '%private message%' and summary::text not like '%@example.invalid%' and not (summary?'secret');
 begin
 perform crm_patient_campaign('patients','{}'); raise exception 'Staff can read recipients';
 exception when raise_exception then if sqlerrm<>'Administrator required' then raise; end if; end;
 reset role;
 update public.staff_users set active=false where user_id=auth.uid();
 set local role authenticated;
 begin perform crm_campaign_status();raise exception 'inactive staff authorized';exception when insufficient_privilege then null;end;
 set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000002"}';
 begin perform crm_campaign_status();raise exception 'patient authorized';exception when insufficient_privilege then null;end;
 reset role;
 set local role anon;
 begin perform crm_campaign_status();raise exception 'anonymous access';exception when insufficient_privilege then null;end;
end $$;
rollback;
