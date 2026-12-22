-- Run only in an empty, disposable Postgres database using psql -v ON_ERROR_STOP=1.
-- No Nova credentials, existing accounts or patient records needed.
create role anon;
create role authenticated;
create schema auth;
create function auth.jwt() returns jsonb language sql as $$
  select current_setting('request.jwt.claims')::jsonb
$$;
create function auth.uid() returns uuid language sql as $$
  select (auth.jwt()->>'sub')::uuid
$$;
create table auth.users(id uuid primary key,email text);
create table auth.sessions(id uuid primary key,user_id uuid,created_at timestamptz default now(),not_after timestamptz,user_agent text);
create table public.staff_users(user_id uuid,role text,active boolean,full_name text,email text);
create table public.lab_result_history(changed_by uuid,changed_at timestamptz,old_status text);
\ir ../supabase/migrations/20261222024348_staff_security_visibility.sql

insert into public.staff_users(user_id, role, active, full_name) values
  (md5('admin')::uuid,'admin',true,'Owner'), (md5('staff')::uuid,'staff',true,'Shared'),
  (md5('disabled')::uuid,'admin',false,'Former admin'), (md5('doctor')::uuid,'doctor',true,'Doctor');
insert into auth.sessions(id,user_id,user_agent)
select md5(who||'-session')::uuid, md5(who)::uuid, 'Mozilla/5.0 (Windows NT 10.0) Chrome/120.0 Safari/537.36'
from unnest(array['admin','staff','patient','disabled','doctor']) who;
insert into public.lab_result_history select md5('staff')::uuid, now()-i*interval '1 minute','verified' from generate_series(1,5) i;
insert into public.lab_result_history select md5('staff')::uuid, now(), 'entered';
create function pg_temp.identify(actor text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',jsonb_build_object('sub',md5(actor)::uuid,'session_id',md5(actor||'-session')::uuid)::text,false);
end;
$$;
create function pg_temp.expect_denied(command text) returns void language plpgsql as $$
begin
  execute command;
  raise exception 'Unexpectedly allowed %', command;
exception when insufficient_privilege then null;
end;
$$;

set role anon;
do $$ begin
  perform pg_temp.expect_denied('select public.staff_security_overview()');
  perform pg_temp.expect_denied('select public.staff_portal_seen(null)');
end $$;
set role authenticated;
do $$
declare who text;
begin
  foreach who in array array['disabled','patient','staff','doctor'] loop
    perform pg_temp.identify(who);
    perform pg_temp.expect_denied('select public.staff_security_overview()');
    perform pg_temp.expect_denied('select public.staff_label_browser(1,null)');
    perform pg_temp.expect_denied('select * from nova_monitor.visits');
    if who in ('patient','disabled') then
      perform pg_temp.expect_denied('select public.staff_portal_seen(null)');
    end if;
  end loop;
  perform pg_temp.identify('staff');
  perform public.staff_portal_seen(md5('reception')::uuid);
  perform public.staff_portal_seen(md5('duplicate')::uuid);
  perform pg_temp.identify('admin');
  perform public.staff_portal_seen(null);
  perform public.staff_label_browser(1,'Reception');
  perform pg_temp.expect_denied('select * from nova_monitor.browsers');
end $$;
reset role;
delete from auth.sessions where user_id=md5('staff')::uuid;
insert into auth.sessions(id,user_id,user_agent) values (md5('other')::uuid,md5('staff')::uuid,'Mozilla/5.0 (iPhone) Version/19.0 Mobile Safari/604.1');
set role authenticated;
do $$
declare snapshot jsonb;
begin
  perform set_config('request.jwt.claims',jsonb_build_object('sub',md5('staff')::uuid,'session_id',md5('other')::uuid)::text,false);
  perform public.staff_portal_seen(md5('other-browser')::uuid);
  perform pg_temp.identify('admin');
  snapshot := public.staff_security_overview();
  assert jsonb_array_length(snapshot->'sessions')=3;
  assert snapshot->'sessions' @> '[{"name":"Shared","label":"Reception","browser":"Chrome","open":false,"new_browser":false}]';
  assert snapshot->'sessions' @> '[{"name":"Shared","platform":"iPhone","open":true,"new_browser":true}]';
  assert snapshot->'sessions' @> '[{"name":"Owner","current":true,"open":true}]';
  assert snapshot->'bursts' @> '[{"name":"Shared","changes":5}]';
  assert snapshot::text !~ 'session_id|browser_key|user_agent|token|Mozilla|[0-9a-f]{8}-[0-9a-f]{4}';
end $$;
reset role;
-- The same workstation can sign in again with its original label. Old
-- sessions and unused browser names age out without affecting Auth rows.
update nova_monitor.visits set last_seen=now()-interval '31 days'
  where session_id = md5('other')::uuid;
insert into auth.sessions(id,user_id,user_agent) values (md5('return')::uuid, md5('staff')::uuid,'Firefox/128');
set role authenticated;
do $$
declare snapshot jsonb;
begin
  perform set_config('request.jwt.claims',jsonb_build_object('sub',md5('staff')::uuid,'session_id',md5('return')::uuid)::text,false);
  perform public.staff_portal_seen(md5('reception')::uuid);
  perform pg_temp.identify('admin');
  snapshot := public.staff_security_overview();
  assert jsonb_array_length(snapshot->'sessions')=3;
  assert snapshot->'sessions' @> '[{"name":"Shared","label":"Reception","browser":"Firefox","open":true,"new_browser":false}]';
end $$;
reset role;
do $$ begin
  assert not exists (select 1 from nova_monitor.browsers where browser_key=md5('other-browser')::uuid);
  assert exists (select 1 from auth.sessions where id=md5('other')::uuid);
end $$;
update auth.sessions set not_after=now()-interval '1 minute' where user_id=md5('admin')::uuid;
set role authenticated;
do $$ begin
  perform pg_temp.expect_denied('select public.staff_security_overview()');
  perform pg_temp.expect_denied('select public.staff_portal_seen(null)');
end $$;
reset role;
\echo Staff security checks passed
