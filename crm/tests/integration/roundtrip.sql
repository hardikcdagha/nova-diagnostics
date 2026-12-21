begin;
set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000001"}';
update home_collection_requests set account_user_id='00000000-0000-4000-8000-000000000002',online_reference=gen_random_uuid() where full_name='Sample booking';
select id as booking from home_collection_requests where full_name='Sample booking' \gset
set local role authenticated;
update home_collection_requests set status='Called' where id=:'booking';
update contact_enquiries set status='Contacted' where full_name='Sample enquiry';
do $$
declare v jsonb;
begin
 assert crm_access('nova');
 assert exists(select from contact_enquiries where status='Contacted');
 select lab_register_visit(jsonb_build_object('patient_name','Fixture walk in','sex','female','mobile','9999999998','payment',jsonb_build_object('mode','cash','amount_inr',200),'tests',jsonb_build_array(jsonb_build_object('test_id',id,'price_inr',410)))) into v from lab_tests where code='CBC';
 assert exists(select from lab_visits l join patients p on l.patient_id=p.id join lab_invoices i on i.visit_id=l.id join lab_payments b on b.invoice_id=i.id where l.id=(v->>'visit_id')::uuid and l.lab_no=v->>'lab_no' and p.full_name='Fixture walk in' and i.total_inr=410 and b.amount_inr=200 and b.mode='cash');
end $$;
set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000002","email":"patient@example.invalid"}';
select nova_appointment('check',:'booking') as checked \gset
select nova_appointment('cancel',:'booking') as cancelled \gset
do $$ begin assert not crm_access('nova'); end $$;
set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000001"}';
do $$ begin assert exists(select from home_collection_requests where status='Cancelled' and full_name='Sample booking'); end $$;
rollback;
