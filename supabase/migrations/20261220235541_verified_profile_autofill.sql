-- An account may use one verified personal identity. Never join a family
-- by shared email/phone, or grant access to the clinical tables.
create table nova_checkout.profile_links (
 owner_id uuid primary key references auth.users on delete cascade,
 source_type text not null check(source_type in ('record','visit','report')),
 source_id uuid not null,
 binding bytea not null,
 method text not null check(method in ('staff','receipt','contacts')),
 approved_by uuid,
 linked_at timestamptz not null default now(),
 unique(source_type,source_id)
);
create table nova_checkout.profile_codes (
 code_hash bytea primary key,
 source_type text not null,
 source_id uuid not null,
 binding bytea not null,
 issued_by uuid not null,
 expires_at timestamptz not null,
 unique(source_type,source_id)
);
create table nova_checkout.profile_attempts (
 owner_id uuid primary key references auth.users on delete cascade,
 started timestamptz not null,
 attempts int not null,
 opted_out boolean not null default false
);
alter table nova_checkout.profile_links enable row level security;
alter table nova_checkout.profile_codes enable row level security;
alter table nova_checkout.profile_attempts enable row level security;
revoke all on nova_checkout.profile_links,nova_checkout.profile_codes,nova_checkout.profile_attempts
 from public,anon,authenticated;

create function nova_checkout.mobile_number(raw text) returns text language sql immutable strict
 set search_path='' as $$
 select substring(regexp_replace(raw,'[^0-9]','','g') from '^(?:91|0)?([6-9][0-9]{9})$')
$$;
create function nova_checkout.person_name(raw text) returns text language sql immutable strict
 set search_path='' as $$
 select nullif(trim(regexp_replace(regexp_replace(lower(trim(raw)),
   '^(mr|mrs|ms|miss|master|dr|shri|smt)[. ]+', ''), '[[:space:]]+', ' ', 'g')),'')
$$;

-- Resolve only an exact staff-selected row or the exact published report.
-- An associated visit must agree on identity. A patient_id alone can point
-- to a relative, so do not search their other visits or reports.
create function nova_checkout.profile_source(kind text, row_key uuid)
returns table(person text, phone text, dob date, sex text, years int, observed date, mail text, address text)
language sql stable set search_path='' as $$
 with source as (
   select p.full_name nm,p.mobile mob,p.date_of_birth born,p.gender gender,p.age age,
     coalesce(p.last_seen_at,p.updated_at,p.created_at)::date recorded,p.email email,null::text addr,null::uuid pid
   from public.patients p where kind='record' and p.id=row_key
   union all
   select v.patient_name,v.mobile,v.date_of_birth,v.sex,v.age_years,v.visit_date,v.email,v.address,v.patient_id
   from public.lab_visits v where kind='visit' and v.id=row_key and v.status<>'cancelled'
   union all
   select r.patient_name,r.patient_mobile,coalesce(r.patient_dob,v.date_of_birth),coalesce(r.patient_sex,v.sex),
     coalesce(r.patient_age,v.age_years),coalesce(r.report_date,v.visit_date,r.created_at::date),r.patient_email,
     coalesce(nullif(trim(r.patient_address),''),v.address),r.patient_id
   from public.reports r left join public.lab_visits v on v.report_id=r.id and v.status='published'
    and nova_checkout.person_name(v.patient_name)=nova_checkout.person_name(r.patient_name)
    and nova_checkout.mobile_number(v.mobile)=nova_checkout.mobile_number(r.patient_mobile)
    and lower(trim(v.email))=lower(trim(r.patient_email))
    and (v.date_of_birth is null or r.patient_dob is null or v.date_of_birth=r.patient_dob)
    and (r.patient_sex is null or lower(v.sex)=lower(r.patient_sex))
   where kind='report' and r.id=row_key and r.status='ready' and r.revoked_at is null
     and (r.expires_at is null or r.expires_at>now())
 ), exact as (
   select s.*,coalesce(s.born,p.date_of_birth) birthday,lower(coalesce(s.gender,p.gender)) gender_value
   from source s left join public.patients p on p.id=s.pid
    and nova_checkout.person_name(p.full_name)=nova_checkout.person_name(s.nm)
    and nova_checkout.mobile_number(p.mobile)=nova_checkout.mobile_number(s.mob)
    and lower(trim(p.email))=lower(trim(s.email))
    and (s.born is null or p.date_of_birth is null or s.born=p.date_of_birth)
    and (s.gender is null or p.gender is null or lower(p.gender)=lower(s.gender))
 )
 select trim(nm), nova_checkout.mobile_number(mob),
   case when birthday between date '1900-01-01' and (now() at time zone 'Asia/Kolkata')::date then birthday end,
   case when gender_value in ('male','female','other') then gender_value end,
   case when age between 0 and 120 then age end,recorded,lower(nullif(trim(email),'')),nullif(trim(addr),'')
 from exact where length(trim(nm)) between 2 and 150 and (select count(*) from exact)=1
$$;

-- A changed sign-in email or a reassigned source invalidates the old proof.
create function nova_checkout.binding(mail text, details jsonb) returns bytea
language sql immutable strict set search_path='' as $$
 select sha256(convert_to(jsonb_build_array(mail,nova_checkout.person_name(details->>'person'),
   details->>'phone',details->>'mail')::text,'UTF8'))
$$;

-- Staff issue only after identifying the person. Bind the code to the
-- verified sign-in email the patient supplies, including for paper-only records.
create function nova_checkout.issue_profile_code(kind text,row_key uuid,account_email text,expected_name text)
returns text language plpgsql security definer set search_path='' as $$
declare
 mail text:=lower(trim(account_email));
 detail jsonb;
 secret text;
begin
 if auth.uid() is null or not coalesce(public.is_staff_or_admin(),false)
    then raise exception 'Unavailable' using errcode='42501'; end if;
 if mail is null or length(mail)>254 or mail !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
    then raise exception 'Check sign-in email'; end if;
 select to_jsonb(s) into detail from nova_checkout.profile_source(kind,row_key) s;
 if detail is null or nova_checkout.person_name(detail->>'person') is distinct from nova_checkout.person_name(expected_name)
    then raise exception 'Refresh patient details'; end if;
 delete from nova_checkout.profile_codes where expires_at<=now();
 secret:=upper(left(replace(gen_random_uuid()::text,'-',''),12));
 insert into nova_checkout.profile_codes(code_hash,source_type,source_id,binding,issued_by,expires_at)
 values(sha256(convert_to(secret,'UTF8')),kind,row_key,nova_checkout.binding(mail,detail),auth.uid(),now()+interval '10 minutes')
 on conflict(source_type,source_id) do update set code_hash=excluded.code_hash,binding=excluded.binding,
   issued_by=excluded.issued_by,expires_at=excluded.expires_at;
 return secret;
end $$;

-- Only the server-side Auth record supplies identity. No client-supplied
-- owner, phone metadata, email metadata or report-list ordering is trusted.
create function nova_checkout.my_profile(operation text,proof text,mobile text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 uid uuid:=auth.uid();
 mail text;
 confirmed_phone text;
 link nova_checkout.profile_links;
 ticket nova_checkout.profile_codes;
 detail jsonb;
 kind text;
 row_key uuid;
 attempts_used int;
 matched int;
begin
 if uid is null or operation is null or operation not in ('read','receipt','staff','disconnect') then
   raise exception 'Unavailable' using errcode='42501';
 end if;
 select lower(nullif(trim(u.email),'')),case when u.phone_confirmed_at is not null then nova_checkout.mobile_number(u.phone) end
   into mail,confirmed_phone from auth.users u where u.id=uid and u.email_confirmed_at is not null
   and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now());
 if mail is null then return '{"state":"unverified"}'; end if;
 perform pg_advisory_xact_lock(hashtextextended('nova-profile:'||uid,0));
 if operation='disconnect' then
   delete from nova_checkout.profile_links where owner_id=uid;
   insert into nova_checkout.profile_attempts values(uid,now(),0,true)
    on conflict(owner_id) do update set opted_out=true;
   return '{"state":"unlinked"}';
 end if;
 select * into link from nova_checkout.profile_links where owner_id=uid;
 if found then
   select to_jsonb(s) into detail from nova_checkout.profile_source(link.source_type,link.source_id) s;
   if detail is not null and nova_checkout.binding(mail,detail)=link.binding
     and (link.method<>'contacts' or (confirmed_phone is not null and confirmed_phone=detail->>'phone')) then
     if operation<>'read' then return '{"state":"already_linked"}'; end if;
     return jsonb_build_object('state','linked','details',detail-'mail');
   end if;
   if operation='read' then return '{"state":"reverify"}'; end if;
 end if;
 if operation='read' then
   -- Dual verified contacts may fill only a unique, unambiguous account.
   if confirmed_phone is null or link.owner_id is not null or exists(select from nova_checkout.profile_attempts where owner_id=uid and opted_out) then return '{"state":"unlinked"}'; end if;
   select count(*),(array_agg(p.id))[1] into matched,row_key from public.patients p
    where lower(trim(p.email))=mail or nova_checkout.mobile_number(p.mobile)=confirmed_phone;
   if matched<>1 then return '{"state":"unlinked"}'; end if;
   kind:='record';
   select to_jsonb(s) into detail from nova_checkout.profile_source(kind,row_key) s;
   if detail is null or detail->>'mail' is distinct from mail or detail->>'phone' is distinct from confirmed_phone
      or exists(select from public.lab_visits v where v.status<>'cancelled' and
       (lower(trim(v.email))=mail or nova_checkout.mobile_number(v.mobile)=confirmed_phone)
       and (v.patient_id is distinct from row_key or nova_checkout.person_name(v.patient_name) is distinct from nova_checkout.person_name(detail->>'person')))
      or exists(select from public.reports r where
       (lower(trim(r.patient_email))=mail or nova_checkout.mobile_number(r.patient_mobile)=confirmed_phone)
       and (r.patient_id is distinct from row_key or nova_checkout.person_name(r.patient_name) is distinct from nova_checkout.person_name(detail->>'person')))
   then return '{"state":"unlinked"}'; end if;
   operation:='contacts';
 else
   -- Failed guesses return normally so the limit is committed.
   insert into nova_checkout.profile_attempts as a values(uid,now(),1,false)
   on conflict(owner_id) do update set
    attempts=case when a.started<=now()-interval '15 minutes' then 1 else least(6,a.attempts+1) end,
    started=case when a.started<=now()-interval '15 minutes' then now() else a.started end
   returning attempts into attempts_used;
   if attempts_used>5 then return '{"state":"limited"}'; end if;
   if proof is null or length(proof)>100 or length(mobile)>32 then return '{"state":"unmatched"}'; end if;
   if operation='receipt' then
     -- Same proof used for manual retrieval, plus the verified sign-in address.
     kind:='report';
     select count(*),(array_agg(r.id))[1] into matched,row_key from public.reports r
      where upper(trim(r.report_number))=upper(trim(proof)) and length(trim(proof))>=6
        and lower(trim(r.patient_email))=mail and nova_checkout.mobile_number(r.patient_mobile)=nova_checkout.mobile_number(mobile);
     if matched<>1 then return '{"state":"unmatched"}'; end if;
   else
     select * into ticket from nova_checkout.profile_codes where
       code_hash=sha256(convert_to(upper(regexp_replace(proof,'[ -]','','g')),'UTF8')) and expires_at>now() for update;
     if not found then return '{"state":"unmatched"}'; end if;
     kind:=ticket.source_type;
     row_key:=ticket.source_id;
   end if;
   select to_jsonb(s) into detail from nova_checkout.profile_source(kind,row_key) s;
   if detail is null or (operation='staff' and ticket.binding is distinct from nova_checkout.binding(mail,detail))
     or (operation='receipt' and (detail->>'mail' is distinct from mail or detail->>'phone' is distinct from nova_checkout.mobile_number(mobile)))
     then return '{"state":"unmatched"}'; end if;
 end if;
 -- Do not blend a different patient's chart into an existing personal profile.
 if exists(select from public.patient_details d where d.owner_id=uid and (
    nova_checkout.person_name(d.full_name) is distinct from nova_checkout.person_name(detail->>'person')
    or (d.birth_date is not null and detail->>'dob' is not null and d.birth_date<>(detail->>'dob')::date)
    or (d.sex is not null and detail->>'sex' is not null and d.sex<>detail->>'sex'))) then
    return '{"state":"conflict"}';
 end if;
 begin
   insert into nova_checkout.profile_links(owner_id,source_type,source_id,binding,method,approved_by)
   values(uid,kind,row_key,nova_checkout.binding(mail,detail),operation,ticket.issued_by)
   on conflict(owner_id) do update set source_type=excluded.source_type,source_id=excluded.source_id,
     binding=excluded.binding,method=excluded.method,approved_by=excluded.approved_by,linked_at=now();
 exception when unique_violation then return '{"state":"unmatched"}';
 end;
 delete from nova_checkout.profile_codes where source_type=kind and source_id=row_key;
 delete from nova_checkout.profile_attempts where owner_id=uid;
 return jsonb_build_object('state','linked','details',detail-'mail');
end $$;

create function public.nova_my_profile(operation text default 'read',proof text default null,mobile text default null)
returns jsonb language sql security invoker set search_path='' as $$
 select nova_checkout.my_profile(operation,proof,mobile)
$$;
create function public.nova_issue_profile_code(kind text,row_key uuid,account_email text,expected_name text)
returns text language sql security invoker set search_path='' as $$
 select nova_checkout.issue_profile_code(kind,row_key,account_email,expected_name)
$$;
revoke all on function nova_checkout.mobile_number(text),nova_checkout.person_name(text),
 nova_checkout.profile_source(text,uuid),nova_checkout.binding(text,jsonb),
 nova_checkout.issue_profile_code(text,uuid,text,text),nova_checkout.my_profile(text,text,text),
 public.nova_issue_profile_code(text,uuid,text,text),public.nova_my_profile(text,text,text)
 from public,anon,authenticated;
grant execute on function nova_checkout.issue_profile_code(text,uuid,text,text),nova_checkout.my_profile(text,text,text),
 public.nova_issue_profile_code(text,uuid,text,text),public.nova_my_profile(text,text,text) to authenticated;
