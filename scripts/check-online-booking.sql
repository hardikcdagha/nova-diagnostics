-- Run with psql -X -v ON_ERROR_STOP=1 -f scripts/check-online-booking.sql
-- in a NEW, empty, disposable PostgreSQL database only. Never use a live project.
\set ON_ERROR_STOP on
begin;
create role anon; create role authenticated;
create schema auth;
create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('mock.uid',true),'')::uuid $$;
grant usage on schema auth to anon,authenticated;
create table public.lab_tests(code text primary key,name text, sample_type text,category text,price_inr numeric(12,2),is_active boolean default true);
create table public.home_collection_requests(
  id uuid primary key default gen_random_uuid(),full_name text default 'Synthetic',mobile text default '9000000000',email text,full_address text,area_location text,patient_age int default 30,patient_sex text default 'other',pincode text,preferred_date date default ((now() at time zone 'Asia/Kolkata')::date+1), preferred_time_slot text default '7:30 to 8:30 am',
  booking_source text,account_user_id uuid, family_member_id uuid, status text,staff_notes text,confirmed_date date,confirmed_time_slot text,confirmed_address text,confirmed_test_package text,patient_instructions text,fasting_instructions text,appointment_email_sent_at timestamptz,appointment_email_sent_by uuid,appointment_email_last_error text,created_at timestamptz,updated_at timestamptz,items jsonb, test_package_required text,notes text,prescription_file_path text,fasting_preference text
);
grant insert on public.home_collection_requests to anon,authenticated;
alter table public.home_collection_requests enable row level security;
create policy booking_insert on public.home_collection_requests for insert to anon,authenticated with check(true);
create policy own on public.home_collection_requests for select to authenticated using(account_user_id=auth.uid());
grant select on public.home_collection_requests to authenticated;

create table public.lab_visits(id uuid primary key default gen_random_uuid(), home_collection_id uuid references public.home_collection_requests(id),sample_source text,status text default 'collected',collected_at timestamptz default now());
insert into public.lab_tests(code,name,price_inr) values
  ('CRP','Test A',500),('CBC','Test B',200),('VITD','Test C',1700),
  ('B12','Test D',1200),('FBS','Test E',60),('TSH','Test F',350),
  ('DEMO_HB','Demo',0),('UNPUBLISHED','Not published',100);
\ir ../supabase/migrations/20261220193440_online_test_booking.sql
set role anon;
do $$ begin
  assert (select count(*) from public.booking_catalogue)=6;
  assert not has_table_privilege('public.lab_tests','select');
  assert not has_table_privilege('public.booking_catalogue','update');
  assert not has_table_privilege('public.home_collection_requests','select');
end $$;
insert into public.home_collection_requests(visit_mode,items,booking_quote,status) values
('lab','[{"code":"CRP","price_inr":500}]','{"total":1}','Confirmed'),
('lab','[{"code":"CBC","price_inr":200}]',null,null),
('lab','[{"code":"VITD","price_inr":1700},{"code":"B12","price_inr":1200}]',null,null),
('lab','[{"code":"CRP","price_inr":500},{"slug":"full-body-checkup","name":"Checkup"}]',null,null),
('lab','[]',null,null),(null,null,'{"total":5}',null);
insert into public.home_collection_requests(visit_mode,items,full_address,pincode) values
('home','[{"code":"FBS","price_inr":60}]','demo','400703'),
('home','[{"code":"VITD","price_inr":1700}]','demo','400703');
do $$ declare line jsonb; begin
  for line in select value from jsonb_array_elements('[[{"code":"ZZ","price_inr":123}],[{"code":"CBC","price_inr":1}],[{"code":"CBC","price_inr":200},{"code":"CBC","price_inr":200}],[{"code":"DEMO_HB","price_inr":0}]]') loop
    begin insert into public.home_collection_requests(visit_mode,items) values('lab',line); raise exception 'Bad selection passed';
      exception when others then if sqlerrm<>'BOOKING_PRICE_CHANGED' then raise; end if; end;
  end loop;
  begin insert into public.home_collection_requests(visit_mode,items) values('home','[]'); raise exception 'No address';
    exception when others then if sqlerrm<>'Check home collection address' then raise; end if; end;
  begin insert into public.home_collection_requests(visit_mode,items,preferred_date) values('lab','[]',current_date-2); raise exception 'Backdate';
    exception when others then if sqlerrm<>'Choose a new visit date' then raise; end if; end;
end $$;
reset role;
do $$ begin
 assert exists(select 1 from public.home_collection_requests where booking_quote->>'total'='475.00' and status='New');
 assert exists(select 1 from public.home_collection_requests where (booking_quote->>'total')::numeric=200);
 assert exists(select 1 from public.home_collection_requests where (booking_quote->>'total')::numeric=2800);
 assert exists(select 1 from public.home_collection_requests where (booking_quote->>'subtotal')::numeric=500 and booking_quote->>'total' is null);
 assert exists(select 1 from public.home_collection_requests where visit_mode is null and booking_quote is null);
 assert (select count(*) from public.home_collection_requests where visit_mode='home' and (booking_quote->>'total')::numeric in(60,1700) and (booking_quote->>'discount')::numeric=0 and (booking_quote->>'collection_fee')::numeric=0)=2;
end $$;
update public.lab_tests set price_inr=225 where code='CBC';
update public.lab_tests set is_active=false where code='TSH';
set role authenticated;
set local mock.uid='00000000-0000-4000-8000-000000000001';
insert into public.home_collection_requests(visit_mode,items,account_user_id) values('lab','[{"code":"CBC","price_inr":225}]',auth.uid());
do $$ begin
 assert (select count(*) from public.booking_catalogue)=5;
 assert (select count(*) from public.home_collection_requests)=1;
 assert (select (booking_quote->>'total')::numeric from public.home_collection_requests)=225;
end $$;
set local mock.uid='00000000-0000-4000-8000-000000000002';
do $$ begin
 assert (select count(*) from public.home_collection_requests)=0;
end $$;
reset role;
delete from public.lab_tests where code='CBC';
do $$ begin
 assert not exists(select 1 from public.booking_catalogue where code='CBC');
 assert exists(select 1 from public.home_collection_requests where (booking_quote->>'total')::numeric=200);
end $$;
do $$
declare r uuid;
begin
  select id into strict r from public.home_collection_requests where booking_quote->>'total'='475.00';
  begin
    insert into public.lab_visits(home_collection_id,sample_source) values (r,'home');
    raise exception 'Source mismatch passed';
  exception when others then if sqlerrm not like 'Check the visit type%' then raise; end if;
  end;
  insert into public.lab_visits(home_collection_id,sample_source) values (r,'lab');
  assert (select status='Sample Collected' from public.home_collection_requests where id=r);
  begin
    insert into public.lab_visits(home_collection_id,sample_source) values (r,'lab');
    raise exception 'Duplicate registration passed';
  exception when others then if sqlerrm not like 'Already registered%' then raise; end if;
  end;
  update public.lab_visits set status='cancelled' where home_collection_id=r;
  insert into public.lab_visits(home_collection_id,sample_source) values (r,'lab');
  insert into public.lab_visits(home_collection_id,sample_source) values (null,'lab');
end $$;
rollback;
select 'All isolated pricing and visibility assertions passed';
