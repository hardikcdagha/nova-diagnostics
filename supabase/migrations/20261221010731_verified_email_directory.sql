-- Only account holders with a confirmed Auth address can use this path.
-- A verified address may cover many visits but must identify ONE person.
-- No batch copies into the laboratory register or the patient account.
alter table public.patient_details add column age_years smallint check (age_years between 0 and 120);

create index if not exists nova_patients_mail_key on public.patients(lower(trim(email))) where email is not null;
create index if not exists nova_visit_mail_key on public.lab_visits(lower(trim(email))) where email is not null;
create index if not exists nova_report_mail_key on public.reports(lower(trim(patient_email))) where patient_email is not null;

create function nova_checkout.email_defaults(verified_mail text, account_id uuid)
returns jsonb language sql stable strict set search_path='' as $$
 with candidates as (
   select 'record' kind,p.id,p.full_name nm,p.mobile tel,p.date_of_birth dob,p.gender sex,
     p.age years,null::text address,coalesce(p.updated_at,p.created_at) stamp,1 priority,
     coalesce(p.last_seen_at,p.updated_at,p.created_at)::date observed
   from public.patients p where lower(trim(p.email))=verified_mail
   union all
   select 'visit',v.id,v.patient_name,v.mobile,v.date_of_birth,v.sex,v.age_years,
     v.address,v.created_at,2,v.visit_date
   from public.lab_visits v where lower(trim(v.email))=verified_mail and v.status<>'cancelled'
   union all
   select 'report',r.id,r.patient_name,r.patient_mobile,r.patient_dob,r.patient_sex,r.patient_age,
     r.patient_address,r.created_at,3,coalesce(r.report_date,r.created_at::date)
   from public.reports r where lower(trim(r.patient_email))=verified_mail
     and r.status='ready' and r.revoked_at is null and (r.expires_at is null or r.expires_at>now())
 ), people as (
   select c.kind,c.id,trim(c.nm) nm,nova_checkout.person_name(c.nm) name_key,
     nova_checkout.mobile_number(c.tel) phone,c.dob,
     case when lower(c.sex) in ('male','female','other') then lower(c.sex) end sex,
     case when c.years between 0 and 120 then c.years end years,
     nullif(trim(c.address),'') address,c.observed,c.stamp,c.priority,
     exists(select from nova_checkout.profile_links l where l.source_type=c.kind
       and l.source_id=c.id and l.owner_id<>account_id) other_owner
   from candidates c
 ), resolved as (
   select count(*) n, min(name_key) name_key,
     (array_agg(nm order by priority,stamp desc,id))[1] person,
     min(phone) phone,min(dob) dob,min(sex) sex,
     (array_agg(years order by observed desc nulls last,priority,stamp desc,id) filter(where years is not null))[1] years,
     max(observed) filter(where years is not null) observed,
     (array_agg(address order by observed desc nulls last,priority,stamp desc,id) filter(where address is not null))[1] address,
     bool_or(other_owner or name_key is null or length(nm) not between 2 and 150) or
       count(distinct name_key)>1 or count(distinct phone)>1 or count(distinct dob)>1
       or count(distinct sex)>1 or count(*) filter(where kind='record')>1 as ambiguous
   from people
 )
 select case when n=0 then '{"state":"unlinked"}'::jsonb
  when ambiguous or exists(select from public.patient_details d where d.owner_id=account_id and (
      nova_checkout.person_name(d.full_name) is distinct from r.name_key or
      d.birth_date<>r.dob or d.sex<>r.sex)) then '{"state":"ambiguous"}'::jsonb
  else jsonb_build_object('state','linked','method','email','details',jsonb_build_object(
    'person',person,'phone',phone,'sex',sex,'address',address,'years',years,'observed',observed,
    'dob',case when dob between date '1900-01-01' and (now() at time zone 'Asia/Kolkata')::date then dob end))
  end from resolved r
$$;
revoke all on function nova_checkout.email_defaults(text,uuid) from public,anon,authenticated;

create or replace function nova_checkout.my_profile(operation text,proof text,mobile text)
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
 if uid is null or operation is null or operation not in ('read','receipt','staff','disconnect','resume') then
   raise exception 'Unavailable' using errcode='42501';
 end if;
 select lower(nullif(trim(u.email),'')),case when u.phone_confirmed_at is not null then nova_checkout.mobile_number(u.phone) end
   into mail,confirmed_phone from auth.users u where u.id=uid and u.email_confirmed_at is not null
   and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now());
 if mail is null then return '{"state":"unverified"}'; end if;
 perform pg_advisory_xact_lock(hashtextextended('nova-profile:'||uid,0));
 if operation='resume' then
   update nova_checkout.profile_attempts set opted_out=false where owner_id=uid;
   operation:='read';
 end if;
 if operation='disconnect' then
   delete from nova_checkout.profile_links where owner_id=uid;
   insert into nova_checkout.profile_attempts values(uid,now(),0,true)
    on conflict(owner_id) do update set opted_out=true;
   return '{"state":"disconnected"}';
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
   if exists(select from nova_checkout.profile_attempts where owner_id=uid and opted_out)
     then return '{"state":"disconnected"}'; end if;
   -- Calculate on each load. New staff entries, a newly shared email or a
   -- revoked record take effect without a bulk copy or a stale automatic link.
   return nova_checkout.email_defaults(mail,uid);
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


-- An online profile is a suggestion for registration, never an order or
-- patient record. Only active staff can look up saved, confirmed accounts.
create function nova_checkout.directory(term text, profile_key uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
 q text:=lower(trim(coalesce(term,'')));
 digits text:=regexp_replace(q,'[^0-9]','','g');
 today date:=(now() at time zone 'Asia/Kolkata')::date;
begin
 if auth.uid() is null or not coalesce(public.is_staff_or_admin(),false) then
   raise exception 'Unavailable' using errcode='42501';
 end if;
 if profile_key is null and length(q) not between 2 and 150 then return '[]'; end if;
 return (select coalesce(jsonb_agg(to_jsonb(hit)),'[]'::jsonb) from (
   select true as online,d.owner_id as id,d.full_name,d.mobile,u.email,d.birth_date as date_of_birth,
     case when d.birth_date is not null then extract(year from age(today,d.birth_date))::int else d.age_years end as age,
     d.sex as gender,u.created_at,
     (select case when count(*)=1 then min(concat_ws(', ',nullif(a.house,''),nullif(a.building,''),
       nullif(a.locality,''),nullif(a.landmark,''),a.pincode)) end
       from public.patient_addresses a where a.owner_id=d.owner_id) as address
   from public.patient_details d join auth.users u on u.id=d.owner_id
   where u.email_confirmed_at is not null and nullif(trim(u.email),'') is not null and u.deleted_at is null
     and (u.banned_until is null or u.banned_until<=now())
     and case when profile_key is not null then d.owner_id=profile_key
       else strpos(lower(d.full_name),q)>0 or strpos(lower(u.email),q)>0
         or (length(digits)>=4 and strpos(d.mobile,right(digits,10))>0) end
   order by (lower(trim(d.full_name))=q) desc,u.created_at desc,d.owner_id
   limit 30
 ) hit);
end $$;

create function public.nova_directory(term text default '',profile_key uuid default null)
returns jsonb language sql stable security invoker set search_path='' as $$
 select nova_checkout.directory(term,profile_key)
$$;
revoke all on function nova_checkout.directory(text,uuid), public.nova_directory(text,uuid) from public,anon,authenticated;
grant execute on function nova_checkout.directory(text,uuid), public.nova_directory(text,uuid) to authenticated;
