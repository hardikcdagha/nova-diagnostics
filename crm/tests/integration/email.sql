begin;
set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000001"}';
insert into crm_records(workspace,kind,title,stage,details) values
 ('nova','campaigns','Offers','Approved','{"Channel":"Email","Audience":"A","Body":"Test"}'),
 ('nova','contacts','Client','Active','{"Segment":"A","Email":"c@example.invalid"}'),
 ('nova','calls','Important','Draft','{"Channel":"Email","Email":"staff@example.invalid","Body":"Test"}');
insert into crm_records(workspace,kind,title,stage,related,details)
 select 'nova','consents','Permission','Granted','contacts:'||id,'{"Channel":"Email","Purpose":"Marketing","Evidence":"Synthetic","Email":"c@example.invalid"}'
 from crm_records where title='Client';
do $$
declare auth_data jsonb; u jsonb:='{"status":200,"daily":{"used":24,"limit":100},"monthly":{"used":749,"limit":3000}}';
begin
 select jsonb_build_object('secret',secret,'email',true,'whatsapp',true) into auth_data from crm_messaging.config;
 perform crm_dispatch('ready',auth_data||jsonb_build_object('usage',u));
 assert crm_messaging.email_hold(clock_timestamp()) is null;
 update crm_messaging.config set checked=now()-interval '8 minutes' where singleton;
 assert crm_messaging.email_hold(clock_timestamp()) like 'Waiting%';
 perform crm_dispatch('ready',auth_data||'{"usage":{"status":429}}');
 assert crm_messaging.email_hold(clock_timestamp()) like 'Waiting%';
 perform crm_dispatch('ready',auth_data||jsonb_build_object('usage',jsonb_set(u,'{monthly,used}','750')));
 assert crm_messaging.email_hold(clock_timestamp()) like 'Capacity%';
 perform crm_dispatch('ready',auth_data||jsonb_build_object('usage',jsonb_set(u,'{daily,used}','25')));
 assert crm_messaging.email_hold(clock_timestamp()) like 'Capacity%';
 set local role authenticated;
 assert (select crm_prepare_campaign(id,'nova') from crm_records where kind='campaigns')=1;
 begin
  perform crm_claim_email(id,updated_at) from crm_records where kind='calls' and details ? 'Campaign ID';
  raise exception 'contact bypassed reserve';
 exception when raise_exception then if sqlerrm not like 'Campaign paused.%' then raise; end if; end;
 assert (select crm_claim_email(id,updated_at)->>'to' from crm_records where title='Important')='staff@example.invalid';
 reset role;
 assert not exists(select from crm_messaging.email_attempts);
 perform crm_dispatch('ready',auth_data||jsonb_build_object('usage',u));
 set local role authenticated;
 assert (select crm_claim_email(id,updated_at)->>'to' from crm_records where kind='calls' and details ? 'Campaign ID')='c@example.invalid';
 reset role;
 assert crm_messaging.email_hold(clock_timestamp()) like 'Waiting for the five%';
 update crm_messaging.email_attempts set reserved=now()-interval '5 minutes';
 insert into crm_messaging.email_attempts select now()-interval '1 hour' from generate_series(1,19);
 assert crm_messaging.email_hold(clock_timestamp()) like '24-hour%';
 update crm_messaging.email_attempts set reserved=now()-interval '24 hours' where reserved=(select max(reserved) from crm_messaging.email_attempts);
 assert crm_messaging.email_hold(clock_timestamp()) is null;
 insert into crm_messaging.email_attempts select now()-interval '5 days' from generate_series(1,480);
 assert crm_messaging.email_hold(clock_timestamp()) like '30-day%';
 update crm_messaging.email_attempts set reserved=now()-interval '720 hours' where reserved=now()-interval '24 hours';
 assert crm_messaging.email_hold(clock_timestamp()) is null;
end $$;
rollback;
