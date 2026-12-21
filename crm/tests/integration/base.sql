-- Synthetic stand-in for the original, pre-migration Supabase objects.
create role anon;
create role authenticated;
create role service_role;
create schema auth;
create schema storage;
create table storage.objects(id uuid primary key, bucket_id text,name text);
alter table storage.objects enable row level security;
create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,banned_until timestamptz,phone text,phone_confirmed_at timestamptz,raw_user_meta_data jsonb default '{}',deleted_at timestamptz,created_at timestamptz default now(),last_sign_in_at timestamptz);
create function auth.uid() returns uuid language sql stable as $$select (nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid$$;
create function auth.email() returns text language sql stable as $$select nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'email'$$;
create function auth.role() returns text language sql stable as $$select current_user::text$$;
grant usage on schema auth to anon,authenticated;
create table staff_users(id uuid primary key default gen_random_uuid(),user_id uuid unique references auth.users,active boolean default true,role text,created_at timestamptz default now());
create function is_staff_or_admin() returns boolean language sql stable security definer as $$select exists(select from public.staff_users where user_id=auth.uid() and active)$$;
create function is_admin() returns boolean language sql stable security definer as $$select exists(select from public.staff_users where user_id=auth.uid() and active and role='admin')$$;
create table patients(id uuid primary key default gen_random_uuid(),full_name text,mobile text,email text,normalized_mobile text,normalized_email text,source text,last_seen_at timestamptz,age int,gender text,date_of_birth date,notes text,created_at timestamptz default now(),updated_at timestamptz default now());
create table reports(id uuid primary key default gen_random_uuid(),report_number text unique,patient_id uuid references patients,patient_name text,patient_mobile text,patient_email text,test_name text,report_date date,file_path text,token_hash text,status text,expires_at timestamptz,revoked_at timestamptz,download_count int,max_downloads int,uploaded_by uuid,created_at timestamptz default now(),updated_at timestamptz default now(),token text);
create table contact_enquiries(id uuid primary key default gen_random_uuid(),full_name text,mobile text,email text,inquiry_type text,message text,status text default 'New',staff_notes text,created_at timestamptz default now(),updated_at timestamptz default now());
create table prescription_requests(like contact_enquiries including all,preferred_service text,area_location text,prescription_file_path text,notes text);
create table home_collection_requests(like contact_enquiries including all,area_location text,full_address text,preferred_date date,preferred_time_slot text,test_package_required text,fasting_preference text,prescription_file_path text,notes text,confirmed_date date,confirmed_time_slot text,confirmed_address text,confirmed_test_package text,fasting_instructions text,patient_instructions text,appointment_email_sent_at timestamptz,appointment_email_last_error text,appointment_email_sent_by uuid);
create table profiles(id uuid primary key,full_name text,mobile text,email text);
create table report_access_logs(id uuid primary key, report_id uuid);
do $$declare t text;begin
foreach t in array array['patients','reports','staff_users','contact_enquiries','home_collection_requests','prescription_requests'] loop
execute format('alter table %I enable row level security',t);
execute format('grant select,insert,update,delete on %I to authenticated',t);
execute format('create policy staff_access on %I for all to authenticated using(is_staff_or_admin()) with check(is_staff_or_admin())',t);
end loop;end$$;
create policy reports_patient_read_own on reports for select to authenticated using(patient_email=auth.email());
