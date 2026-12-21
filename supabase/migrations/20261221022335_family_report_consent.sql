-- A saved booking contact is never a report grant. Only the person reached
-- at the staff-held address can approve. Requests and grants are private.
create table nova_checkout.family_permissions (
  member_id uuid primary key references public.family_members(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade,
  binding bytea not null,
  ticket_hash text unique not null check(ticket_hash ~ '^[a-f0-9]{64}$'),
  requested_at timestamptz not null default now(),
  approved_at timestamptz
);
create index family_permission_owner on nova_checkout.family_permissions(owner_id);
create table nova_checkout.family_requests (
  owner_id uuid not null references auth.users(id) on delete cascade,
  patient_id uuid references public.patients(id) on delete cascade,
  sent_at timestamptz not null default now()
);
create index family_requests_time on nova_checkout.family_requests(sent_at);
alter table nova_checkout.family_permissions enable row level security;
alter table nova_checkout.family_requests enable row level security;
revoke all on nova_checkout.family_permissions,nova_checkout.family_requests from public,anon,authenticated;

-- Match exactly one staff chart. A booking phone, delivery email, editable
-- profile, address or previous report alone cannot authorize sharing.
create function nova_checkout.family_source(account uuid, member uuid)
returns table(chart uuid, recipient text, requester text, fingerprint bytea)
language sql stable strict set search_path='' as $$
 with matches as (
   select p.id,lower(nullif(trim(p.email),'')) mail,lower(trim(u.email)) requester,
     nova_checkout.person_name(p.full_name) nm,nova_checkout.mobile_number(p.mobile) phone,
     p.date_of_birth birth,lower(p.gender) gender,f.date_of_birth given_birth,f.sex given_sex,
     f.relation, count(*) over() hits
   from public.family_members f join auth.users u on u.id=f.account_user_id
   join public.patients p on nova_checkout.person_name(p.full_name)=nova_checkout.person_name(f.full_name)
     and nova_checkout.mobile_number(p.mobile)=nova_checkout.mobile_number(f.mobile)
     and (p.date_of_birth is null or f.date_of_birth=p.date_of_birth)
     and (p.gender is null or f.sex is null or lower(p.gender)=lower(f.sex))
   where f.id=member and f.account_user_id=account and f.relation<>'self'
     and u.email_confirmed_at is not null and u.deleted_at is null and nullif(trim(u.email),'') is not null
     and (u.banned_until is null or u.banned_until<=now())
 )
 select id,mail,m.requester,sha256(convert_to(jsonb_build_array(account,member,id,mail,m.requester,
   nm,phone,birth,gender,given_birth,given_sex,relation)::text,'UTF8'))
 from matches m where hits=1 and mail<>m.requester and mail ~ '^[^[:space:],;<>@]+@[^[:space:],;<>@]+[.][^[:space:],;<>@]+$'
$$;
revoke all on function nova_checkout.family_source(uuid,uuid) from public,anon,authenticated;

-- Editing the member invalidates approval even if someone restores the old values later.
create function nova_checkout.clear_family_permission() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  delete from nova_checkout.family_permissions where member_id=old.id;
  return new;
end $$;
revoke all on function nova_checkout.clear_family_permission() from public,anon,authenticated;
create trigger nova_family_changed after update on public.family_members
 for each row when ((old.account_user_id,old.full_name,old.mobile,old.date_of_birth,old.sex,old.relation)
  is distinct from (new.account_user_id,new.full_name,new.mobile,new.date_of_birth,new.sex,new.relation))
 execute function nova_checkout.clear_family_permission();

-- Only the Edge Function can request a message or handle an emailed ticket.
-- Account is the server-verified Auth user. Only a digest reaches Postgres.
create function nova_checkout.family_decide(op text,account uuid,member uuid,digest text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  src record;
  grant_row nova_checkout.family_permissions;
begin
  if op='remove' and account is not null then
    delete from nova_checkout.family_permissions where owner_id=account and member_id=member;
    return '{"state":"removed"}';
  end if;
  if digest is null or digest !~ '^[a-f0-9]{64}$' then return '{"state":"invalid"}'; end if;
  if op='request' then
    if account is null or not exists(select from public.family_members f where f.id=member and f.account_user_id=account)
      then return '{"state":"unavailable"}'; end if;
    perform pg_advisory_xact_lock(hashtextextended('family-request:'||account,0));
    delete from nova_checkout.family_requests where sent_at < now()-interval '1 day';
    if (select count(*) from nova_checkout.family_requests where owner_id=account and sent_at>now()-interval '15 minutes')>=5
      then return '{"state":"limited"}'; end if;
    insert into nova_checkout.family_requests(owner_id) values(account);
    select * into src from nova_checkout.family_source(account,member);
    if not found then return '{"state":"unavailable"}'; end if;
    perform pg_advisory_xact_lock(hashtextextended('family-chart:'||src.chart,0));
    select * into grant_row from nova_checkout.family_permissions where member_id=member for update;
    if found and grant_row.binding=src.fingerprint and grant_row.approved_at is not null
      then return '{"state":"approved"}'; end if;
    if exists(select from nova_checkout.family_requests where patient_id=src.chart and sent_at>now()-interval '60 seconds')
      or (select count(*) from nova_checkout.family_requests where patient_id=src.chart)>=6
      then return '{"state":"limited"}'; end if;
    update nova_checkout.family_requests set patient_id=src.chart where owner_id=account and sent_at=now() and patient_id is null;
    insert into nova_checkout.family_permissions(member_id,owner_id,patient_id,binding,ticket_hash)
     values(member,account,src.chart,src.fingerprint,digest)
     on conflict(member_id) do update set owner_id=excluded.owner_id,patient_id=excluded.patient_id,
      binding=excluded.binding,ticket_hash=excluded.ticket_hash,requested_at=now(),approved_at=null;
    return jsonb_build_object('state','send','to',src.recipient,'requester',src.requester);
  end if;
  if op='failed' then
    delete from nova_checkout.family_permissions where ticket_hash=digest and approved_at is null;
    return '{"state":"failed"}';
  end if;
  select * into grant_row from nova_checkout.family_permissions where ticket_hash=digest for update;
  if not found then return '{"state":"invalid"}'; end if;
  if op='revoke' then
    delete from nova_checkout.family_permissions where ticket_hash=digest;
    return '{"state":"removed"}';
  end if;
  select * into src from nova_checkout.family_source(grant_row.owner_id,grant_row.member_id);
  if not found or src.fingerprint is distinct from grant_row.binding or
    (grant_row.approved_at is null and grant_row.requested_at<=now()-interval '15 minutes')
    then return '{"state":"invalid"}'; end if;
  if op='approve' and grant_row.approved_at is null then
    update nova_checkout.family_permissions set approved_at=now() where ticket_hash=digest
      returning approved_at into grant_row.approved_at;
  end if;
  return jsonb_build_object('state',case when grant_row.approved_at is null then 'pending' else 'approved' end,
   'requester',src.requester);
end $$;
create function public.nova_family_decision(op text,account uuid,member uuid,digest text)
returns jsonb language sql security invoker set search_path='' as $$
 select nova_checkout.family_decide(op,account,member,digest)
$$;
revoke all on function public.nova_family_decision(text,uuid,uuid,text),
  nova_checkout.family_decide(text,uuid,uuid,text) from public,anon,authenticated;
grant usage on schema nova_checkout to service_role;
grant execute on function public.nova_family_decision(text,uuid,uuid,text),
  nova_checkout.family_decide(text,uuid,uuid,text) to service_role;

-- A staff correction to the identity or destination requires fresh consent.
create function nova_checkout.clear_chart_permissions() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if (nova_checkout.person_name(old.full_name),nova_checkout.mobile_number(old.mobile),
      lower(trim(old.email)),old.date_of_birth,lower(old.gender))
    is distinct from (nova_checkout.person_name(new.full_name),nova_checkout.mobile_number(new.mobile),
      lower(trim(new.email)),new.date_of_birth,lower(new.gender)) then
    delete from nova_checkout.family_permissions where patient_id=old.id;
  end if;
  return new;
end $$;
revoke all on function nova_checkout.clear_chart_permissions() from public,anon,authenticated;
create index family_permission_chart on nova_checkout.family_permissions(patient_id);
create trigger nova_family_chart_changed after update of full_name,mobile,email,date_of_birth,gender on public.patients
 for each row execute function nova_checkout.clear_chart_permissions();

create function nova_checkout.my_family_access()
returns table(member_id uuid,patient_id uuid,approved boolean)
language sql stable security definer set search_path='' as $$
 select g.member_id,g.patient_id,g.approved_at is not null
 from nova_checkout.family_permissions g
 cross join lateral nova_checkout.family_source(g.owner_id,g.member_id) x
 where g.owner_id=(select auth.uid()) and x.chart=g.patient_id and x.fingerprint=g.binding
   and (g.approved_at is not null or g.requested_at>now()-interval '15 minutes')
$$;
revoke all on function nova_checkout.my_family_access() from public,anon,authenticated;
create function nova_checkout.family_status() returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_object_agg(member_id,case when approved then 'approved' else 'pending' end),'{}'::jsonb)
 from nova_checkout.my_family_access()
$$;
create function public.nova_family_status() returns jsonb
language sql stable security invoker set search_path='' as $$ select nova_checkout.family_status() $$;
revoke all on function public.nova_family_status(),nova_checkout.family_status() from public,anon,authenticated;
grant execute on function public.nova_family_status(),nova_checkout.family_status() to authenticated;

-- Sharing grants access through the patient projections only. No additional
-- RLS access to the underlying report, patient, or visit rows is granted.
create function nova_checkout.report_index()
returns table(id uuid,report_number text,patient_name text,patient_mobile text,test_name text,
 report_date date,status text,download_count int,created_at timestamptz,person_key text,member_id uuid)
language sql stable security definer set search_path='' as $$
 with direct as materialized (select distinct nova_checkout.my_report_ids() id),
 family as materialized (
   select distinct on (r.id) r.id,f.member_id from nova_checkout.my_family_access() f
   join public.patients p on p.id=f.patient_id
   join public.reports r on r.patient_id=p.id or
      (r.patient_id is null and exists(select from public.lab_visits v where v.report_id=r.id and v.patient_id=p.id))
   left join public.lab_visits v on v.report_id=r.id
   where f.approved and r.status='ready' and r.revoked_at is null and (r.expires_at is null or r.expires_at>now())
     and nova_checkout.person_name(r.patient_name)=nova_checkout.person_name(p.full_name)
     and (r.patient_sex is null or p.gender is null or lower(r.patient_sex)=lower(p.gender))
     and (r.patient_dob is null or p.date_of_birth is null or r.patient_dob=p.date_of_birth)
     and not nova_checkout.superseded_pdf(r.id,r.report_number,r.file_path)
     and not exists(select from nova_checkout.account_reports a where a.report_id=r.id
       and (a.visit_id is distinct from v.id or a.patient_id is distinct from p.id))
     and not exists(select from nova_checkout.mail_releases a where a.report_id=r.id
       and (a.visit_id is distinct from v.id or a.patient_id is distinct from p.id))
     and (v.id is null or (v.status='published' and v.patient_id=p.id
       and nova_checkout.person_name(v.patient_name)=nova_checkout.person_name(p.full_name)
       and (v.sex is null or coalesce(lower(p.gender),lower(r.patient_sex),lower(v.sex))=lower(v.sex))
       and (v.date_of_birth is null or coalesce(p.date_of_birth,r.patient_dob,v.date_of_birth)=v.date_of_birth)
       and not exists(select from public.lab_visits v2 where v2.report_id=r.id and v2.id<>v.id)))
   order by r.id,f.member_id
 ), scoped as (
   select r.id,r.report_number,r.patient_name,case when d.id is not null then r.patient_mobile end phone,
     r.test_name,r.report_date,r.status,r.download_count,r.created_at,f.member_id,
     nova_checkout.person_name(r.patient_name) nm,
     -- Keep the patient identifier private and scope the key to this viewer.
     encode(sha256(convert_to(jsonb_build_array((select auth.uid()),nova_checkout.person_name(r.patient_name),
       coalesce(r.patient_id,v.patient_id),case when coalesce(r.patient_id,v.patient_id) is null then
         case when coalesce(r.patient_dob,v.date_of_birth) is not null
           and nova_checkout.mobile_number(r.patient_mobile) is not null then
           jsonb_build_array(coalesce(r.patient_dob,v.date_of_birth),nova_checkout.mobile_number(r.patient_mobile))
           else to_jsonb(r.id) end end)::text,'UTF8')),'hex') k,
     lower(coalesce(p.gender,v.sex,r.patient_sex)) sex,
     coalesce(extract(year from age((now() at time zone 'Asia/Kolkata')::date,
        coalesce(p.date_of_birth,v.date_of_birth,r.patient_dob)))::int,
        p.age,v.age_years,r.patient_age,case when v.age_months is not null or v.age_days is not null then 0 end) years,
     substring(lower(trim(r.patient_name)) from '^(mr|mrs|ms|miss|master)[. ]+') prefix
   from (select id from direct union select id from family) a
   join public.reports r on r.id=a.id
   left join direct d on d.id=a.id
   left join family f on f.id=a.id
   left join public.lab_visits v on v.report_id=r.id
   left join public.patients p on p.id=coalesce(r.patient_id,v.patient_id)
     and nova_checkout.person_name(p.full_name)=nova_checkout.person_name(r.patient_name)
 ), named as (
   select s.*,
     first_value(sex) over(partition by k order by sex is null,report_date desc,created_at desc,id) gender,
     first_value(years) over(partition by k order by years is null,report_date desc,created_at desc,id) age_now,
     first_value(prefix) over(partition by k order by prefix is null,report_date desc,created_at desc,id) prior
   from scoped s
 )
 select id,report_number::text,
   case when gender='male' or (gender is null and prior in ('mr','master'))
       then case when age_now<18 or (age_now is null and prior='master') then 'Master ' else 'Mr. ' end
     when gender='female' or (gender is null and prior in ('mrs','ms','miss'))
       then case when age_now<18 or (age_now is null and prior='miss') then 'Miss ' else 'Mrs. ' end
     else '' end || coalesce(initcap(nm),patient_name),
   phone::text,test_name::text,report_date::date,status::text,download_count::int,created_at::timestamptz,k,member_id
 from named order by report_date desc,created_at desc,id
$$;
create function public.nova_report_index()
returns table(id uuid,report_number text,patient_name text,patient_mobile text,test_name text,
 report_date date,status text,download_count int,created_at timestamptz,person_key text,member_id uuid)
language sql stable security invoker set search_path='' as $$ select * from nova_checkout.report_index() $$;
revoke all on function nova_checkout.report_index(),public.nova_report_index() from public,anon,authenticated;
grant execute on function nova_checkout.report_index(),public.nova_report_index() to authenticated;

-- Keep existing callers, including the signed download service, on the same scope.
create or replace function public.nova_my_reports()
returns table(id uuid,report_number text,patient_name text,patient_mobile text,test_name text,
 report_date date,status text,download_count int,created_at timestamptz)
language sql stable security invoker set search_path='' as $$
 select id,report_number,patient_name,patient_mobile,test_name,report_date,status,download_count,created_at
 from nova_checkout.report_index()
$$;

CREATE OR REPLACE FUNCTION public.patient_lab_history()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  out jsonb;
begin
  if auth.uid() is null then
    return '[]'::jsonb;
  end if;

  select coalesce(jsonb_agg(vis order by vis->>'published_at' desc), '[]'::jsonb)
  into out
  from (
    select jsonb_build_object(
      'visit_id', v.id,
      'lab_no', v.lab_no,
      'visit_date', v.visit_date,
      'published_at', v.published_at,
      'patient_name', ix.patient_name,
      'person_key', ix.person_key,
      'age_years', v.age_years,
      'age_months', v.age_months,
      'age_days', v.age_days,
      'sex', v.sex,
      'doctor_name', v.doctor_name,
      'report_number', r.report_number,
      'results', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'parameter_id', res.parameter_id,
                 'code', p.code,
                 'name', coalesce(nullif(p.print_name, ''), p.name),
                 'department', coalesce(pn.department, p.department),
                 'panel', pn.name,
                 'test', vt.test_name,
                 'result_type', p.result_type,
                 'decimals', p.decimals,
                 'unit', res.unit,
                 'value_text', res.value_text,
                 'value_num', res.value_num,
                 'ref_low', res.ref_low,
                 'ref_high', res.ref_high,
                 'ref_text', res.ref_text,
                 'flag', res.flag,
                 'comment', res.comment,
                 'interpretation', p.interpretation,
                 'verified_at', res.verified_at)
               order by vt.position, res.position)
        from public.lab_results res
        join public.lab_visit_tests vt on vt.id = res.visit_test_id and vt.status <> 'cancelled'
        join public.lab_parameters p on p.id = res.parameter_id
        left join public.lab_panels pn on pn.id = res.panel_id
        where res.visit_id = v.id
          and res.status = 'verified'
          and (res.value_num is not null or coalesce(res.value_text, '') <> '')
      ), '[]'::jsonb)
    ) as vis
    from public.lab_visits v
    join public.reports r on r.id = v.report_id
    join nova_checkout.report_index() ix on ix.id=r.id
    where v.status = 'published'
      and r.status = 'ready'
  ) s;

  return out;
end;
$function$;
