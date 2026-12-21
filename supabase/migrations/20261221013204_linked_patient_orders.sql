-- One clinical patient per explicitly selected online profile. Neither an Auth
-- UUID nor the ID of the person who booked a family visit is a patient_id.
create table nova_checkout.patient_accounts (
  patient_id uuid primary key references public.patients(id) on delete cascade,
  owner_id uuid unique references auth.users(id) on delete set null,
  linked_at timestamptz not null default now()
);
-- Pin the association to this order, never to historical orders.
create table nova_checkout.order_accounts (
  visit_id uuid primary key references public.lab_visits(id) on delete cascade,
  patient_id uuid not null,
  owner_id uuid references auth.users(id) on delete set null
);
alter table nova_checkout.order_accounts enable row level security;
revoke all on nova_checkout.order_accounts from public,anon,authenticated;
-- Bind each release separately. A new account cannot inherit a published
-- report just by acquiring the original email address or editing its profile.
create table nova_checkout.account_reports (
  report_id uuid primary key references public.reports(id) on delete cascade,
  visit_id uuid not null,
  patient_id uuid not null,
  owner_id uuid references auth.users(id) on delete set null
);
create index account_reports_owner on nova_checkout.account_reports(owner_id);
alter table nova_checkout.patient_accounts enable row level security;
alter table nova_checkout.account_reports enable row level security;
revoke all on nova_checkout.patient_accounts,nova_checkout.account_reports from public,anon,authenticated;

-- Called in the same transaction as registration, before allocating a number.
-- Re-read the verified profile. Never trust a browser's assertion of ownership.
create function nova_checkout.patient_for_order(p jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  account uuid := nullif(p->>'online_profile_id','')::uuid;
  clinical uuid := nullif(p->>'patient_id','')::uuid;
  person text := nova_checkout.person_name(p->>'patient_name');
  phone text := nova_checkout.mobile_number(p->>'mobile');
  mail text := nullif(lower(btrim(p->>'email')),'');
  born date := nullif(p->>'date_of_birth','')::date;
  saved record;
  matched public.patients;
  prior uuid;
  candidates uuid[];
begin
  if auth.uid() is null or not coalesce(public.is_staff_or_admin(),false) then
    raise exception 'Staff only' using errcode='42501';
  end if;
  if account is null and clinical is not null then return clinical; end if;
  -- The phone lock also serializes ordinary registration with a concurrent
  -- first visit from a profile. Different relatives can still share a phone.
  if phone is not null then
    perform pg_advisory_xact_lock(hashtextextended('nova-registration:'||phone,0));
  end if;
  if account is null then
    if phone is null or person is null then return null; end if;
    -- A regular repeat visit may arrive through a booking or name search.
    -- Only consider previously linked records here. Never claim a new account.
    select array_agg(r.id) into candidates
      from public.patients r join nova_checkout.patient_accounts a on a.patient_id=r.id
      where nova_checkout.mobile_number(r.mobile)=phone and nova_checkout.person_name(r.full_name)=person
        and (mail is null or lower(trim(r.email))=mail)
        and (born is null or r.date_of_birth is null or r.date_of_birth=born)
        and (r.gender is null or r.gender=p->>'sex');
    if cardinality(candidates)>1 then raise exception 'NOVA_PATIENT_AMBIGUOUS'; end if;
    return candidates[1];
  end if;
  perform pg_advisory_xact_lock(hashtextextended('nova-account:'||account,0));
  select d.full_name,d.birth_date,d.sex,d.mobile,lower(trim(u.email)) email into saved
    from public.patient_details d join auth.users u on u.id=d.owner_id
    where d.owner_id=account and u.email_confirmed_at is not null and u.deleted_at is null
      and (u.banned_until is null or u.banned_until<=now()) for share of d,u;
  if not found or person is null or mail is null or phone is null
    or person is distinct from nova_checkout.person_name(saved.full_name)
    or mail is distinct from saved.email
    or (saved.birth_date is not null and born is distinct from saved.birth_date)
    or (saved.mobile is not null and phone is distinct from saved.mobile)
    or (saved.sex is not null and (p->>'sex') is distinct from saved.sex)
  then raise exception 'NOVA_PROFILE_CHANGED'; end if;

  select patient_id into prior from nova_checkout.patient_accounts where owner_id=account;
  if prior is null then
    -- Include older visits with a missing email and title variants. A saved
    -- account is never authority to merge people or alter older clinical data.
    select array_agg(r.id) into candidates from public.patients r
      where nova_checkout.person_name(r.full_name)=person
        and (lower(trim(r.email))=mail or nova_checkout.mobile_number(r.mobile)=phone);
    if cardinality(candidates)>1 then raise exception 'NOVA_PATIENT_AMBIGUOUS'; end if;
    prior:=candidates[1];
  end if;
  if clinical is not null and clinical is distinct from prior then raise exception 'NOVA_PROFILE_CHANGED'; end if;
  if prior is not null then
    select * into matched from public.patients where id=prior for update;
    if not found or nova_checkout.person_name(matched.full_name) is distinct from person
      or (born is not null and matched.date_of_birth<>born) or (matched.gender<>p->>'sex')
      or exists (select from nova_checkout.patient_accounts a where a.patient_id=prior and a.owner_id is distinct from account)
      or (not exists (select from nova_checkout.patient_accounts a where a.patient_id=prior)
          and (nullif(lower(trim(matched.email)),'')<>mail or nova_checkout.mobile_number(matched.mobile)<>phone))
    then raise exception 'NOVA_PATIENT_AMBIGUOUS'; end if;
  else
    insert into public.patients(full_name,mobile,normalized_mobile,email,date_of_birth,age,gender,source)
      values(trim(p->>'patient_name'),phone,phone,mail,born,nullif(p->>'age_years','')::int,p->>'sex','lab_registration')
      returning id into prior;
  end if;
  insert into nova_checkout.patient_accounts(patient_id,owner_id) values(prior,account)
    on conflict (patient_id) do nothing;
  if not exists(select from nova_checkout.patient_accounts where patient_id=prior and owner_id=account)
    then raise exception 'NOVA_PATIENT_AMBIGUOUS'; end if;
  return prior;
end $$;
revoke all on function nova_checkout.patient_for_order(jsonb) from public,anon,authenticated;
grant execute on function nova_checkout.patient_for_order(jsonb) to authenticated;

CREATE OR REPLACE FUNCTION public.lab_register_visit(p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_visit   uuid;
  v_lab_no  text;
  v_bill_no text;
  v_invoice uuid;
  v_patient uuid;
  v_mobile  text := nullif(btrim(p->>'mobile'), '');
  v_name    text := btrim(p->>'patient_name');
  v_vt      uuid;
  v_sub     numeric(10, 2) := 0;
  t         record;
  pay       jsonb := p->'payment';
begin
  if not public.is_staff_or_admin() then
    raise exception 'Staff only' using errcode = '42501';
  end if;
  if jsonb_array_length(coalesce(p->'tests', '[]'::jsonb)) = 0 then
    raise exception 'Add at least one test';
  end if;

  -- Resolve the selected portal account first. Keep walk-in registration intact.
  v_patient := nova_checkout.patient_for_order(p);
  if v_patient is null and v_mobile is not null then
    select id into v_patient from public.patients
      where mobile = v_mobile and lower(btrim(full_name)) = lower(v_name)
      order by created_at limit 1;
    if v_patient is null then
      insert into public.patients (full_name, mobile, email, normalized_mobile, source, age, gender)
      values (v_name, v_mobile, nullif(lower(btrim(p->>'email')), ''), v_mobile, 'lab_registration',
              nullif(p->>'age_years', '')::int, p->>'sex')
      returning id into v_patient;
    end if;
  end if;

  v_lab_no := public.lab_next_lab_no(nullif(p->>'doctor_id', '')::uuid);
  insert into public.lab_visits (
    lab_no, patient_id, patient_name, age_years, age_months, age_days, date_of_birth, sex, mobile, email, address,
    doctor_id, doctor_name, centre_id, sample_source, home_collection_id, priority, clinical_notes,
    collected_at, status)
  values (
    v_lab_no, v_patient, v_name,
    nullif(p->>'age_years', '')::smallint, nullif(p->>'age_months', '')::smallint, nullif(p->>'age_days', '')::smallint,
    nullif(p->>'date_of_birth', '')::date,
    p->>'sex', v_mobile, nullif(lower(btrim(p->>'email')), ''), nullif(btrim(p->>'address'), ''),
    nullif(p->>'doctor_id', '')::uuid, nullif(btrim(p->>'doctor_name'), ''), nullif(p->>'centre_id', '')::uuid,
    coalesce(nullif(p->>'sample_source', ''), 'lab'), nullif(p->>'home_collection_id', '')::uuid,
    coalesce(nullif(p->>'priority', ''), 'routine'), nullif(btrim(p->>'clinical_notes'), ''),
    case when coalesce((p->>'collected')::boolean, false) then now() end,
    case when coalesce((p->>'collected')::boolean, false) then 'collected' else 'registered' end)
  returning id into v_visit;

  for t in
    select (x->>'test_id')::uuid as test_id, coalesce((x->>'price_inr')::numeric, 0) as price, ord
    from jsonb_array_elements(p->'tests') with ordinality as a(x, ord)
  loop
    insert into public.lab_visit_tests (visit_id, test_id, test_name, price_inr, position)
    select v_visit, lt.id, lt.name, t.price, t.ord from public.lab_tests lt where lt.id = t.test_id
    returning id into v_vt;
    if v_vt is null then
      raise exception 'Unknown test %', t.test_id;
    end if;
    v_sub := v_sub + t.price;

    insert into public.lab_results (visit_id, visit_test_id, parameter_id, panel_id, position, unit)
    select v_visit, v_vt, x.parameter_id, x.panel_id, x.pos, x.unit
    from (
      select pp.parameter_id, c.panel_id, c.position * 1000 + pp.position as pos, lp.unit
        from public.lab_test_components c
        join public.lab_panel_parameters pp on pp.panel_id = c.panel_id
        join public.lab_parameters lp on lp.id = pp.parameter_id
       where c.test_id = t.test_id
      union all
      select c.parameter_id, null, c.position * 1000, lp.unit
        from public.lab_test_components c
        join public.lab_parameters lp on lp.id = c.parameter_id
       where c.test_id = t.test_id and c.parameter_id is not null
    ) x
    order by x.pos
    on conflict (visit_test_id, parameter_id) do nothing;
    v_vt := null;
  end loop;

  v_bill_no := public.lab_next_number('bill');
  insert into public.lab_invoices (visit_id, bill_no, price_list_id, subtotal_inr, discount_inr, discount_note, bill_to, account_name)
  values (v_visit, v_bill_no, nullif(p->>'price_list_id', '')::uuid, v_sub,
          least(coalesce((p->>'discount_inr')::numeric, 0), v_sub), nullif(btrim(p->>'discount_note'), ''),
          coalesce(nullif(p->>'bill_to', ''), 'patient'), nullif(btrim(p->>'account_name'), ''))
  returning id into v_invoice;

  if pay is not null and coalesce((pay->>'amount_inr')::numeric, 0) > 0 then
    insert into public.lab_payments (invoice_id, amount_inr, mode, reference)
    values (v_invoice, (pay->>'amount_inr')::numeric, pay->>'mode', nullif(btrim(pay->>'reference'), ''));
  end if;

  return jsonb_build_object('visit_id', v_visit, 'lab_no', v_lab_no, 'bill_no', v_bill_no);
end;
$function$;


-- Carry a proven link forward only when the selected chart and the
-- registration agree. A booking contact may be a parent or relative.
create function nova_checkout.attach_order() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  dest uuid;
  chart public.patients;
  profile record;
begin
  select owner_id into dest from nova_checkout.patient_accounts where patient_id=new.patient_id;
  if not found then return new; end if;
  if auth.uid() is null or not coalesce(public.is_staff_or_admin(),false) then
    raise exception 'Staff only' using errcode='42501';
  end if;
  select * into chart from public.patients where id=new.patient_id;
  select lower(trim(u.email)) email,d.birth_date,d.sex,d.mobile,d.full_name into profile
    from auth.users u left join public.patient_details d on d.owner_id=u.id
    where u.id=dest and u.deleted_at is null and u.email_confirmed_at is not null;
  if not found then return new; end if;
  if nova_checkout.person_name(chart.full_name) is distinct from nova_checkout.person_name(new.patient_name)
     or chart.date_of_birth<>new.date_of_birth or chart.gender<>new.sex
     or (profile.full_name is not null and nova_checkout.person_name(profile.full_name) is distinct from nova_checkout.person_name(new.patient_name))
     or profile.birth_date<>new.date_of_birth or profile.sex<>new.sex
     or (nullif(trim(new.email),'') is not null and lower(trim(new.email)) is distinct from profile.email)
     or (new.email is null and (nova_checkout.mobile_number(new.mobile) is null or
        nova_checkout.mobile_number(new.mobile) is distinct from coalesce(profile.mobile,nova_checkout.mobile_number(chart.mobile))))
  then raise exception 'NOVA_PROFILE_CHANGED'; end if;
  insert into nova_checkout.order_accounts(visit_id,patient_id,owner_id) values (new.id,new.patient_id,dest);
  return new;
end $$;
revoke all on function nova_checkout.attach_order() from public,anon,authenticated;
create trigger nova_attach_order after insert on public.lab_visits
 for each row when (new.patient_id is not null) execute function nova_checkout.attach_order();

-- Bind a new release to the same account even for older staff clients.
-- Never backfill old reports just because a name or phone happened to match.
create function nova_checkout.attach_release() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  dest uuid;
  chart public.patients;
begin
  if new.patient_id is null or new.report_id is null or new.status<>'published' then return new; end if;
  select owner_id into dest from nova_checkout.order_accounts where visit_id=new.id and patient_id=new.patient_id;
  if not found then return new; end if;
  if auth.uid() is null or not coalesce(public.is_staff_or_admin(),false) then
    raise exception 'Staff only' using errcode='42501';
  end if;
  select * into chart from public.patients where id=new.patient_id;
  if nova_checkout.person_name(chart.full_name) is distinct from nova_checkout.person_name(new.patient_name)
    or chart.date_of_birth<>new.date_of_birth or chart.gender<>new.sex
    or not exists (select from public.reports r where r.id=new.report_id and r.patient_id=new.patient_id
       and nova_checkout.person_name(r.patient_name)=nova_checkout.person_name(new.patient_name))
  then raise exception 'NOVA_PROFILE_CHANGED'; end if;
  insert into nova_checkout.account_reports(report_id,visit_id,patient_id,owner_id)
    values(new.report_id,new.id,new.patient_id,dest)
    on conflict(report_id) do nothing;
  if not exists(select from nova_checkout.account_reports where visit_id=new.id and report_id=new.report_id
     and patient_id=new.patient_id and owner_id is not distinct from dest)
  then raise exception 'NOVA_PROFILE_CHANGED'; end if;
  return new;
end $$;
revoke all on function nova_checkout.attach_release() from public,anon,authenticated;
create trigger nova_attach_release after insert or update of report_id,status on public.lab_visits
 for each row when (new.report_id is not null and new.status='published')
 execute function nova_checkout.attach_release();

-- One database transaction after the private PDF upload. On a failure no ready
-- row is left discoverable by email, and any existing release stays in place.
create function public.nova_publish_lab_report(p jsonb) returns uuid
language plpgsql security invoker set search_path='' as $$
declare
  v public.lab_visits;
  rid uuid;
begin
  if auth.uid() is null or not coalesce(public.is_staff_or_admin(),false) then
    raise exception 'Staff only' using errcode='42501';
  end if;
  select * into v from public.lab_visits where id=(p->>'visit_id')::uuid for update;
  if not found or v.status='cancelled' or v.lab_no is distinct from p->>'lab_no'
    or v.report_id is distinct from (p->>'previous')::uuid
    or v.patient_id is distinct from (p->>'patient_id')::uuid
    or v.patient_name is distinct from p->>'name' or v.mobile is distinct from p->>'mobile'
    or v.email is distinct from p->>'email'
    or v.updated_at is distinct from (p->>'updated_at')::timestamptz
  then raise exception 'NOVA_ORDER_CHANGED'; end if;
  insert into public.reports(report_number,patient_id,patient_name,patient_mobile,patient_email,
    test_name,report_date,file_path,token_hash,token,status,uploaded_by)
  values(p->>'number',v.patient_id,v.patient_name,coalesce(v.mobile,''),v.email,p->>'label',
    v.visit_date,(p->>'number')||'/'||v.lab_no||'.pdf',p->>'hash',p->>'token','ready',auth.uid())
  returning id into rid;
  update public.lab_visits set report_id=rid, status='published', published_at=now() where id=v.id;
  if not found then raise exception 'NOVA_ORDER_CHANGED'; end if;
  return rid;
end $$;
revoke all on function public.nova_publish_lab_report(jsonb) from public,anon,authenticated;
grant execute on function public.nova_publish_lab_report(jsonb) to authenticated;

-- One scope for PDFs, results, trends and account export. Even staff using
-- the patient UI only see their own reports here. Earlier unbound reports
-- keep their existing verified-email delivery route.
create function nova_checkout.my_report_ids() returns setof uuid
language sql stable security definer set search_path='' as $$
  with me as (
    select id,lower(trim(email)) mail from auth.users
    where id=(select auth.uid()) and email_confirmed_at is not null and deleted_at is null
      and nullif(trim(email),'') is not null and (banned_until is null or banned_until<=now())
  )
  select r.id from me join nova_checkout.account_reports ar on ar.owner_id=me.id
    join public.lab_visits v on v.id=ar.visit_id and v.patient_id=ar.patient_id
    join public.reports r on r.id=ar.report_id and v.report_id=r.id and r.patient_id=ar.patient_id
    where v.status='published' and r.status='ready' and r.revoked_at is null
      and (r.expires_at is null or r.expires_at>now())
  union all
  select r.id from me join public.reports r on lower(trim(r.patient_email))=me.mail
    where r.status='ready' and r.revoked_at is null and (r.expires_at is null or r.expires_at>now())
      and not exists(select from nova_checkout.account_reports ar where ar.report_id=r.id)
$$;
revoke all on function nova_checkout.my_report_ids() from public,anon,authenticated;
grant execute on function nova_checkout.my_report_ids() to authenticated;
alter policy reports_patient_read_own on public.reports to authenticated
 using (id in (select nova_checkout.my_report_ids()));

create function public.nova_my_reports()
returns table(id uuid,report_number text,patient_name text,patient_mobile text,test_name text,
  report_date date,status text,download_count int,created_at timestamptz)
language sql stable security invoker set search_path='' as $$
 select r.id,r.report_number::text,r.patient_name::text,r.patient_mobile::text,r.test_name::text,
   r.report_date::date,r.status::text,r.download_count::int,r.created_at::timestamptz
 from public.reports r where r.id in (select nova_checkout.my_report_ids())
 order by r.report_date desc,r.created_at desc
$$;
revoke all on function public.nova_my_reports() from public,anon,authenticated;
grant execute on function public.nova_my_reports() to authenticated;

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
      'patient_name', v.patient_name,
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
    where v.status = 'published'
      and r.status = 'ready'
      and r.id in (select nova_checkout.my_report_ids())
  ) s;

  return out;
end;
$function$;

-- Do not return another account's clinical defaults after an email change.
create or replace function nova_checkout.email_defaults(verified_mail text, account_id uuid)
returns jsonb language sql stable strict set search_path='' as $$
 with candidates as (
   select 'record' kind,p.id,p.full_name nm,p.mobile tel,p.date_of_birth dob,p.gender sex,
     p.age years,null::text address,coalesce(p.updated_at,p.created_at) stamp,1 priority,
     coalesce(p.last_seen_at,p.updated_at,p.created_at)::date observed
   from public.patients p where lower(trim(p.email))=verified_mail
     and not exists(select from nova_checkout.patient_accounts a where a.patient_id=p.id and a.owner_id is distinct from account_id)
   union all
   select 'visit',v.id,v.patient_name,v.mobile,v.date_of_birth,v.sex,v.age_years,
     v.address,v.created_at,2,v.visit_date
   from public.lab_visits v where lower(trim(v.email))=verified_mail and v.status<>'cancelled'
     and not exists(select from nova_checkout.order_accounts a where a.visit_id=v.id and a.owner_id is distinct from account_id)
   union all
   select 'report',r.id,r.patient_name,r.patient_mobile,r.patient_dob,r.patient_sex,r.patient_age,
     r.patient_address,r.created_at,3,coalesce(r.report_date,r.created_at::date)
   from public.reports r where lower(trim(r.patient_email))=verified_mail
     and not exists(select from nova_checkout.account_reports a where a.report_id=r.id and a.owner_id is distinct from account_id)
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
