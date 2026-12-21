begin;
set request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000001"}';
insert into patients(full_name,email,mobile) values ('One','one@example.invalid','9876543210'),('Two','two@example.invalid','9876543211');
insert into crm_records(workspace,title,kind,related,stage,details)
 select 'nova',full_name,'consents','patients:'||id,'Granted',jsonb_build_object('Email',email,'Phone',mobile,'Evidence','opt-in','Channel',ch,'Purpose','Marketing')
 from patients cross join (values('Email'),('WhatsApp'))v(ch) where full_name in ('One','Two');
do $$
declare secret jsonb; a jsonb; b jsonb; j jsonb;
begin
 select jsonb_build_object('secret',config.secret) into secret from crm_messaging.config;
 perform crm_dispatch('ready',secret||jsonb_build_object('email',true,'whatsapp',true));
 set local role authenticated;
 begin
 perform crm_dispatch('claim',secret); raise exception 'worker access leaked';
 exception when insufficient_privilege then null; end;
 select jsonb_build_object('channel','Email','purpose','Marketing','subject','Test','body','Offer','id',gen_random_uuid()) into a;
 select a||jsonb_build_object('audience',jsonb_agg(p)) into a from jsonb_array_elements(crm_patient_campaign('patients',a)) p where (p->>'eligible')::boolean;
 assert jsonb_array_length(a->'audience')=2;
 begin
 perform crm_patient_campaign('schedule',a||jsonb_build_object('audience',(a->'audience')||(a->'audience')));
 raise exception 'duplicate recipients accepted';
 exception when raise_exception then if sqlerrm not like 'Refresh%' then raise; end if;end;
 b:=a||jsonb_build_object('due',now()+interval '1 day','id',gen_random_uuid());
 perform crm_patient_campaign('schedule',b);
 reset role;
 assert crm_dispatch('claim',secret)='null'::jsonb;
 set local role authenticated;
 perform crm_patient_campaign('cancel',b);
 perform crm_patient_campaign('schedule',a);
 perform crm_patient_campaign('schedule',a);
 update crm_records set stage='Withdrawn' where kind='consents' and title='One' and details->>'Channel'='Email';
 reset role;
 j:=crm_dispatch('claim',secret);
 if j?'skip' then j:=crm_dispatch('claim',secret);else assert crm_dispatch('claim',secret)?'skip';end if;
 assert j->>'destination'='two@example.invalid';
 assert crm_dispatch('finish',secret||jsonb_build_object('id',j->>'id','state','accepted'))='true'::jsonb;
 assert crm_dispatch('claim',secret)='null'::jsonb;
 perform crm_dispatch('unsubscribe',j);
 assert (crm_patient_campaign('history')->'items' @> '[{"accepted":1,"skipped":1}]');
 assert not exists(select from jsonb_array_elements(crm_patient_campaign('patients',a)) p where (p->>'eligible')::boolean);
 a:=a||jsonb_build_object('channel','WhatsApp','id',gen_random_uuid());
 select a||jsonb_build_object('audience',jsonb_agg(p)) into a from jsonb_array_elements(crm_patient_campaign('patients',a)) p where (p->>'eligible')::boolean;
 perform crm_patient_campaign('schedule',a);
 perform crm_dispatch('ready',secret||jsonb_build_object('email',true,'whatsapp',false));
 assert crm_dispatch('claim',secret)='null'::jsonb;
 assert (crm_patient_campaign('history')->'items' @> '[{"channel":"WhatsApp","pending":2}]');
 perform crm_dispatch('ready',secret||jsonb_build_object('email',true,'whatsapp',true));
 update patients set mobile=null where full_name='One';
 j:=crm_dispatch('claim',secret);
 if j?'skip' then j:=crm_dispatch('claim',secret);else assert crm_dispatch('claim',secret)?'skip';end if;
 assert j->>'destination'='919876543211' and j->>'body'='Offer';
 perform crm_dispatch('unsubscribe',j);
 assert not crm_messaging.allowed((select id from patients where full_name='Two'),'WhatsApp','Marketing','919876543211');
 assert crm_dispatch('claim',secret)='null'::jsonb;
 -- Verify the bulk limit against an isolated, synthetic WhatsApp list.
 insert into patients(full_name,mobile) select 'Bulk '||i,(9000000000+i)::text from generate_series(1,501) i;
 insert into crm_records(workspace,title,kind,related,stage,details)
 select 'nova',full_name,'consents','patients:'||id,'Granted',jsonb_build_object('Phone',mobile,'Evidence','fixture','Channel','WhatsApp','Purpose','Marketing')
 from patients where full_name like 'Bulk %';
 select a||jsonb_build_object('id',gen_random_uuid(),'audience',jsonb_agg(jsonb_build_object('id',id,'destination','91'||mobile))) into b from patients where full_name like 'Bulk %';
 set local role authenticated;
 begin perform crm_patient_campaign('schedule',b);raise exception 'oversize campaign allowed';
 exception when raise_exception then if sqlerrm not like 'Select 1 to 500%' then raise;end if;end;
 b:=jsonb_set(b,'{audience}',(b->'audience')-500);
 perform crm_patient_campaign('schedule',b);
 assert crm_patient_campaign('history')->'items' @> '[{"channel":"WhatsApp","pending":500}]';
 perform crm_patient_campaign('cancel',b);
 reset role;
 assert crm_dispatch('claim',secret)='null'::jsonb;
 set local role authenticated;
 set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000002"}';
 begin perform crm_patient_campaign('history'); raise exception 'patient accessed campaigns';
 exception when raise_exception then if sqlerrm<>'Administrator required' then raise; end if;end;
end $$;
rollback;
