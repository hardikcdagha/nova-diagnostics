-- A corrected order gets a new report_id, though older PDFs may still be
-- marked ready. Use the same number/lab_no.pdf convention as publication and
-- order deletion, only to EXCLUDE obsolete versions, never to grant access.
create function nova_checkout.superseded_pdf(rid uuid,number text,path text)
returns boolean language sql stable set search_path='' as $$
  select exists(select from public.lab_visits v
    where v.lab_no=left(split_part(path,'/',2),-4)
      and path=number||'/'||v.lab_no||'.pdf' and v.report_id is distinct from rid)
$$;
revoke all on function nova_checkout.superseded_pdf(uuid,text,text) from public,anon,authenticated;
create index if not exists nova_visit_report_id on public.lab_visits(report_id) where report_id is not null;

-- Resolve one staff identity using the same evidence for autofill and reports.
-- Keep the chart key private. A verified email shared across several charts
-- is ambiguous even if both patients have the same name and phone.
create function nova_checkout.email_identity(verified_mail text, account_id uuid)
returns jsonb language sql stable strict set search_path='' as $$
 with candidates as (
   select 'record' kind,p.id,p.id chart,p.full_name nm,p.mobile tel,p.date_of_birth dob,p.gender sex,
     p.age years,null::text address,coalesce(p.updated_at,p.created_at) stamp,1 priority,
     coalesce(p.last_seen_at,p.updated_at,p.created_at)::date observed
   from public.patients p where lower(trim(p.email))=verified_mail
     and not exists(select from nova_checkout.patient_accounts a where a.patient_id=p.id and a.owner_id is distinct from account_id)
   union all
   select 'visit',v.id,v.patient_id,v.patient_name,v.mobile,v.date_of_birth,v.sex,v.age_years,
     v.address,v.created_at,2,v.visit_date
   from public.lab_visits v where lower(trim(v.email))=verified_mail and v.status<>'cancelled'
     and not exists(select from nova_checkout.order_accounts a where a.visit_id=v.id and a.owner_id is distinct from account_id)
   union all
   select 'report',r.id,coalesce(r.patient_id,v.patient_id),r.patient_name,r.patient_mobile,r.patient_dob,r.patient_sex,r.patient_age,
     r.patient_address,r.created_at,3,coalesce(r.report_date,r.created_at::date)
   from public.reports r left join public.lab_visits v on v.report_id=r.id
   where lower(trim(r.patient_email))=verified_mail and (v.id is null or (v.status='published'
       and (v.patient_id is null or r.patient_id is null or v.patient_id=r.patient_id)
       and nova_checkout.person_name(v.patient_name)=nova_checkout.person_name(r.patient_name)
       and (v.date_of_birth is null or r.patient_dob is null or v.date_of_birth=r.patient_dob)
       and (r.patient_sex is null or lower(r.patient_sex)=lower(v.sex))))
     and not nova_checkout.superseded_pdf(r.id,r.report_number,r.file_path)
     and not exists(select from nova_checkout.account_reports a where a.report_id=r.id and a.owner_id is distinct from account_id)
     and r.status='ready' and r.revoked_at is null and (r.expires_at is null or r.expires_at>now())
 ), people as (
   select c.kind,c.id,c.chart,trim(c.nm) nm,nova_checkout.person_name(c.nm) name_key,
     nova_checkout.mobile_number(c.tel) phone,c.dob,
     case when lower(c.sex) in ('male','female','other') then lower(c.sex) end sex,
     case when c.years between 0 and 120 then c.years end years,
     nullif(trim(c.address),'') address,c.observed,c.stamp,c.priority,
     exists(select from nova_checkout.profile_links l where l.source_type=c.kind
       and l.source_id=c.id and l.owner_id<>account_id) other_owner
   from candidates c
   where not exists(select from nova_checkout.patient_accounts a
     where a.patient_id=c.chart and a.owner_id is distinct from account_id)
 ), resolved as (
   select count(*) n, min(name_key) name_key,
     (array_agg(chart) filter(where chart is not null))[1] chart,
     (array_agg(nm order by priority,stamp desc,id))[1] person,
     (array_agg(phone order by priority,stamp desc,id) filter(where phone is not null))[1] phone,min(dob) dob,min(sex) sex,
     (array_agg(years order by observed desc nulls last,priority,stamp desc,id) filter(where years is not null))[1] years,
     max(observed) filter(where years is not null) observed,
     (array_agg(address order by observed desc nulls last,priority,stamp desc,id) filter(where address is not null))[1] address,
     bool_or(other_owner or name_key is null or length(nm) not between 2 and 150) or
       count(distinct name_key)>1 or count(distinct chart)>1
       -- Accept phone changes within one chart, or contacts documented
       -- by the staff-linked account. Never merge by mobile alone.
       or (count(distinct phone)>1 and not bool_and(chart is not null)
           and not bool_and(phone is null or exists(
         select from nova_checkout.patient_accounts a join public.patients p on p.id=a.patient_id
         where a.owner_id=account_id and nova_checkout.person_name(p.full_name)=people.name_key
           and (nova_checkout.mobile_number(p.mobile)=people.phone or exists(
             select from nova_checkout.order_accounts o join public.lab_visits v on v.id=o.visit_id
             where o.owner_id=account_id and o.patient_id=a.patient_id and v.patient_id=a.patient_id
               and v.status<>'cancelled' and nova_checkout.mobile_number(v.mobile)=people.phone
               and nova_checkout.person_name(v.patient_name)=people.name_key
           ))
       ))) or count(distinct dob)>1
       or count(distinct sex)>1 or count(*) filter(where kind='record')>1 as ambiguous
   from people
 )
 select case when n=0 then '{"state":"unlinked"}'::jsonb
  when ambiguous or exists(select from public.patient_details d where d.owner_id=account_id and (
      nova_checkout.person_name(d.full_name) is distinct from r.name_key or
      d.birth_date<>r.dob or d.sex<>r.sex)) then '{"state":"ambiguous"}'::jsonb
  else jsonb_build_object('state','linked','method','email','chart',r.chart,'details',jsonb_build_object(
    'person',person,'phone',phone,'sex',sex,'address',address,'years',years,'observed',observed,
    'dob',case when dob between date '1900-01-01' and (now() at time zone 'Asia/Kolkata')::date then dob end))
  end from resolved r
$$;

revoke all on function nova_checkout.email_identity(text,uuid) from public,anon,authenticated;

create or replace function nova_checkout.email_defaults(verified_mail text, account_id uuid)
returns jsonb language sql stable strict set search_path='' as $$
 select nova_checkout.email_identity(verified_mail,account_id)-'chart'
$$;

-- Recheck a receipt or staff code against its original source on every read.
-- A stale link never falls through to the broader email path.
create function nova_checkout.report_identity(account_id uuid,mail text,confirmed_phone text)
returns table(chart uuid,detail jsonb,kind text,source_id uuid,method text)
language plpgsql stable set search_path='' as $$
declare
  proof nova_checkout.profile_links;
  resolved jsonb;
begin
  select l.* into proof from nova_checkout.profile_links l where l.owner_id=account_id;
  if not found then
    resolved:=nova_checkout.email_identity(mail,account_id);
    if resolved->>'state'='linked' then
      return query select (resolved->>'chart')::uuid,resolved->'details',null::text,null::uuid,'email'::text;
    end if;
    return;
  end if;
  if proof.source_type='report' and exists(
    select from public.reports r where r.id=proof.source_id and (
      nova_checkout.superseded_pdf(r.id,r.report_number,r.file_path)
      or exists(select from public.lab_visits v where v.report_id=r.id and
        (v.status<>'published' or v.patient_id<>r.patient_id))))
  then return; end if;
  select to_jsonb(s) into resolved from nova_checkout.profile_source(proof.source_type,proof.source_id) s;
  if resolved is null or nova_checkout.binding(mail,resolved) is distinct from proof.binding
    or (proof.method='contacts' and (confirmed_phone is null or confirmed_phone is distinct from (resolved->>'phone')))
  then return; end if;
  return query select case proof.source_type
    when 'record' then proof.source_id
    when 'visit' then (select v.patient_id from public.lab_visits v where v.id=proof.source_id)
    when 'report' then (select coalesce(r.patient_id,v.patient_id) from public.reports r
      left join public.lab_visits v on v.report_id=r.id where r.id=proof.source_id
        and (v.id is null or v.status='published')
        and (v.patient_id is null or r.patient_id is null or v.patient_id=r.patient_id))
    end,resolved,proof.source_type,proof.source_id,proof.method;
end $$;
revoke all on function nova_checkout.report_identity(uuid,text,text) from public,anon,authenticated;

-- Explicit releases stay pinned across email changes. Earlier releases
-- are discovered in place, never copied or granted by a user-entered name.
-- All paths (dashboard, RLS, results, trends and export) use this one set.
create or replace function nova_checkout.my_report_ids() returns setof uuid
language sql stable security definer set search_path='' as $$
  with me as materialized (
    select id,lower(trim(email)) mail,
      case when phone_confirmed_at is not null then nova_checkout.mobile_number(phone) end phone
    from auth.users
    where id=(select auth.uid()) and email_confirmed_at is not null and deleted_at is null
      and nullif(trim(email),'') is not null and (banned_until is null or banned_until<=now())
  ), identity as materialized (
    select me.id owner_id,me.mail,x.chart,x.kind,x.source_id,x.method,
      nova_checkout.person_name(x.detail->>'person') nm,
      (x.detail->>'dob')::date dob,x.detail->>'sex' sex,x.detail->>'phone' mobile
    from me cross join lateral nova_checkout.report_identity(me.id,me.mail,me.phone) x
  ), legacy as (
    select r.id,coalesce(r.patient_id,v.patient_id) chart,
      v.id visit_id,nova_checkout.person_name(r.patient_name) nm,
      coalesce(r.patient_dob,v.date_of_birth) dob,lower(coalesce(r.patient_sex,v.sex)) sex,
      nova_checkout.mobile_number(r.patient_mobile) mobile,
      nullif(lower(trim(r.patient_email)),'') rmail,nullif(lower(trim(v.email)),'') vmail
    from public.reports r left join public.lab_visits v on v.report_id=r.id
    where r.status='ready' and r.revoked_at is null and (r.expires_at is null or r.expires_at>now())
      and not nova_checkout.superseded_pdf(r.id,r.report_number,r.file_path)
      and not exists(select from nova_checkout.account_reports a where a.report_id=r.id)
      and (v.id is null or (v.status='published'
        and nova_checkout.person_name(v.patient_name)=nova_checkout.person_name(r.patient_name)
        and (v.patient_id is null or r.patient_id is null or v.patient_id=r.patient_id)
        and (v.date_of_birth is null or r.patient_dob is null or v.date_of_birth=r.patient_dob)
        and (r.patient_sex is null or lower(r.patient_sex)=lower(v.sex))
        and not exists(select from public.lab_visits v2 where v2.report_id=r.id and v2.id<>v.id)))
  ), held as (
    -- A staff-approved link can point at a record, a visit or a PDF.
    -- Protect that whole chart against a different account's email claim.
    select l.source_type,l.source_id,case l.source_type when 'record' then l.source_id
      when 'visit' then v.patient_id else coalesce(r.patient_id,v.patient_id) end chart
    from nova_checkout.profile_links l
    left join public.reports r on l.source_type='report' and r.id=l.source_id
    left join public.lab_visits v on (l.source_type='visit' and v.id=l.source_id) or v.report_id=r.id
    where l.owner_id<>(select id from me)
  )
  select r.id from me join nova_checkout.account_reports ar on ar.owner_id=me.id
    join public.lab_visits v on v.id=ar.visit_id and v.patient_id=ar.patient_id
    join public.reports r on r.id=ar.report_id and v.report_id=r.id and r.patient_id=ar.patient_id
    where v.status='published' and r.status='ready' and r.revoked_at is null
      and (r.expires_at is null or r.expires_at>now())
  union all
  select h.id from identity i join legacy h on h.nm=i.nm
    left join public.patients p on p.id=h.chart
    where (i.dob is null or h.dob is null or i.dob=h.dob)
      and (i.sex is null or h.sex is null or i.sex=h.sex)
      and not exists(select from nova_checkout.patient_accounts a
        where a.patient_id=h.chart and a.owner_id is distinct from i.owner_id)
      and not exists(select from nova_checkout.order_accounts a
        where a.visit_id=h.visit_id and a.owner_id is distinct from i.owner_id)
      and not exists(select from held a where a.chart=h.chart or
        (a.source_type='report' and a.source_id=h.id) or (a.source_type='visit' and a.source_id=h.visit_id))
      and (
        -- A verified receipt always identifies its own release. Without a
        -- chart key, a shared mailbox is not sufficient to infer other PDFs.
        (i.kind='report' and i.source_id=h.id)
        or (i.kind='visit' and i.source_id=h.visit_id)
        or (i.method='email' and h.chart is null and (h.rmail=i.mail or h.vmail=i.mail)
            and (h.rmail is null or h.rmail=i.mail) and (h.vmail is null or h.vmail=i.mail))
        or (
          h.chart=i.chart and nova_checkout.person_name(p.full_name)=i.nm
          and (p.date_of_birth is null or ((i.dob is null or i.dob=p.date_of_birth)
            and (h.dob is null or h.dob=p.date_of_birth)))
          and (p.gender is null or ((i.sex is null or i.sex=lower(p.gender))
            and (h.sex is null or h.sex=lower(p.gender))))
          and (i.method='staff' or nullif(trim(p.email),'') is null or lower(trim(p.email))=i.mail)
          -- With no chart mailbox two different addresses on past orders
          -- must not each inherit the same unaddressed history.
          and (i.method<>'email' or nullif(trim(p.email),'') is not null or h.rmail=i.mail or h.vmail=i.mail or (
            not exists(select from public.lab_visits v where v.patient_id=h.chart and v.status<>'cancelled'
              and nullif(lower(trim(v.email)),'')<>i.mail)
            and not exists(select from public.reports r where r.patient_id=h.chart and r.status='ready'
              and r.revoked_at is null and (r.expires_at is null or r.expires_at>now())
              and nullif(lower(trim(r.patient_email)),'')<>i.mail)
          ))
          -- Old contact data can be missing. A different recipient needs
          -- corroborating clinical data and must not belong to another account.
          and (((h.rmail is null or h.rmail=i.mail) and (h.vmail is null or h.vmail=i.mail))
            or ((lower(trim(p.email))=i.mail or i.method='staff')
              and (h.dob=coalesce(i.dob,p.date_of_birth) or
                h.mobile=coalesce(i.mobile,nova_checkout.mobile_number(p.mobile)))
              and not exists(select from auth.users u where u.id<>i.owner_id
                and u.email_confirmed_at is not null and u.deleted_at is null
                and lower(trim(u.email)) in (h.rmail,h.vmail))))
        )
      )
$$;
revoke all on function nova_checkout.my_report_ids() from public,anon,authenticated;
grant execute on function nova_checkout.my_report_ids() to authenticated;
