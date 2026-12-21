begin;
set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000001"}';
insert into crm_messaging.campaign(id,creator,channel,purpose,subject,body,due)
 select gen_random_uuid(),auth.uid(),ch,'Marketing',ch,'Test',now() from (values('Email'),('WhatsApp')) v(ch);
insert into crm_messaging.delivery(campaign,patient,destination,state,claimed,provider_id,open_key)
 select id,gen_random_uuid(),'test','accepted',now(),channel,gen_random_uuid() from crm_messaging.campaign;
do $$
declare auth_data jsonb; jobs jsonb; mail jsonb; wa jsonb; first_seen timestamptz; token uuid; details jsonb;
begin
 select jsonb_build_object('secret',secret) into auth_data from crm_messaging.config;
 set local role authenticated;
 begin perform crm_receipts('poll',auth_data); raise exception 'staff can write events';exception when insufficient_privilege then null;end;
 reset role;
 jobs:=crm_receipts('poll',auth_data);
 assert jsonb_array_length(jobs)=2;
 assert crm_receipts('poll',auth_data)='[]'::jsonb;
 select j||auth_data into mail from jsonb_array_elements(jobs) j where j->>'channel'='Email';
 select j||auth_data into wa from jsonb_array_elements(jobs) j where j->>'channel'='WhatsApp';
 assert crm_receipts('record',mail||'{"revision":1,"event":"delivered"}')='false'::jsonb;
 assert crm_receipts('record',wa||'{"provider_id":"other","event":"read"}')='false'::jsonb;
 select open_key into token from crm_messaging.delivery where provider_id='Email';
 perform crm_receipts('open',jsonb_build_object('key',token));
 select engaged_at into first_seen from crm_messaging.delivery where provider_id='Email';
 assert first_seen is not null;
 perform crm_receipts('open',jsonb_build_object('key',token));
 assert exists(select from crm_messaging.delivery where engaged_at=first_seen and delivered_at is null);
 perform crm_receipts('record',mail||'{"event":"delivered"}');
 perform crm_receipts('record',mail||'{"event":"waiting"}');
 assert exists(select from crm_messaging.delivery where provider_id='Email' and engaged_at=first_seen and delivered_at is not null);
 perform crm_receipts('record',wa||'{"event":"unavailable"}');
 assert exists(select from crm_messaging.delivery where provider_id='WhatsApp' and check_failed and engaged_at is null and delivered_at is null);
 perform crm_receipts('record',wa||'{"event":"read"}');
 perform crm_receipts('record',wa||'{"event":"delivered"}');
 assert exists(select from crm_messaging.delivery where provider_id='WhatsApp' and check_after is null and delivered_at is not null and engaged_at is not null);
 perform crm_receipts('record',mail||'{"event":"bounced"}');
 assert crm_receipts('record',mail||'{"event":"opened"}')='false'::jsonb;
 assert crm_retry_campaign((select id from crm_messaging.campaign where channel='Email'),jsonb_build_array(mail))=0;
 select crm_campaign_recipients(id) into details from crm_messaging.campaign where channel='Email';
 assert details#>>'{0,bounced}' is not null and details::text not like '%'||token::text||'%';
 assert crm_campaign_status()->'items' @> '[{"channel":"WhatsApp","delivered":1,"engaged":1},{"channel":"Email","bounced":1}]';
end $$;
rollback;
