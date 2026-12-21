-- Changing a clinical contact is a distinct purpose. Booking proofs from
-- older pages, a trusted login, and saved contacts cannot authorize it.
alter table public.patients add column family_mobile_changed_at timestamptz;

create table nova_checkout.family_mobile_changes (
  challenge uuid primary key,
  patient_id uuid not null references public.patients(id) on delete cascade,
  requester uuid references auth.users(id) on delete set null,
  previous_key bytea,
  replacement_key bytea not null,
  changed_at timestamptz not null default now()
);
alter table nova_checkout.family_mobile_changes enable row level security;
revoke all on nova_checkout.family_mobile_changes from public,anon,authenticated;
create index family_mobile_patient on nova_checkout.family_mobile_changes(patient_id);

alter table nova_checkout.family_codes add column consent_ticket text;

-- A phone is a destination, never a patient ID. Count all charts using
-- this email before checking the name. A shared number needs an exact DOB.
create function nova_checkout.family_contact_chart(mail text, nm text, birth date, sex_value text, phone text)
returns table(chart uuid, snapshot bytea, can_change boolean)
language sql stable security invoker set search_path='' as $$
  with candidates as (
    select p.*,count(*) over() hits from public.patients p
      where lower(trim(p.email))=$1
  )
  select c.id,sha256(convert_to(jsonb_build_array(c.id,c.updated_at,c.mobile,c.email,c.full_name,
      c.date_of_birth,c.gender,c.family_mobile_changed_at)::text,'UTF8')),
    $5 is not null and nova_checkout.mobile_number(c.mobile) is distinct from $5
    and (($3 is not null and c.date_of_birth=$3)
      or not exists(select from public.patients other where other.id<>c.id
        and nova_checkout.mobile_number(other.mobile)=$5))
  from candidates c
  where c.hits=1 and nova_checkout.person_name(c.full_name)=$2
    and ($3 is null or c.date_of_birth is null or c.date_of_birth=$3)
    and ($4 is null or c.gender is null or lower(c.gender)=$4)
$$;
revoke all on function nova_checkout.family_contact_chart(text,text,date,text,text) from public,anon,authenticated;

create or replace function nova_checkout.verify_family_contact(
  op text,account uuid,entry jsonb,challenge_id uuid,email_hash text,phone_hash text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  uid uuid:=account;
  login text;
  trusted_phone text;
  linked_phone text;
  full_nm text:=trim(entry->>'full_name');
  nm text:=nova_checkout.person_name(full_nm);
  sex_value text:=nullif(entry->>'sex','');
  birth date:=nullif(entry->>'date_of_birth','')::date;
  rel text:=entry->>'relation';
  editing uuid:=nullif(entry->>'id','')::uuid;
  mail text:=nullif(lower(trim(entry->>'email')),'');
  phone text:=nullif(trim(entry->>'mobile'),'');
  need_email boolean;
  need_phone boolean;
  prior public.family_members;
  confirmed_email boolean:=false;
  confirmed_phone boolean:=false;
  first_code nova_checkout.family_codes;
  first_id uuid;
  sending_mail boolean;
  key_mail bytea;
  key_phone bytea;
  bound bytea;
  prior_version timestamptz;
  attempt nova_checkout.family_codes;
  saved uuid;
  purpose text:=coalesce(entry#>>'{authorization,purpose}','booking');
  change_mobile boolean:=purpose in ('mobile','both');
  ask_reports boolean:=purpose in ('reports','both');
  target_id uuid;
  target_snapshot bytea;
  can_update boolean;
  mobile_updated boolean:=false;
  shared boolean:=false;
  approval record;
  consent_hash text;
begin
  if uid is null or challenge_id is null or op not in ('prepare','start','finish','next','only','failed') or op is null
    then return '{"state":"invalid"}'; end if;
  perform pg_advisory_xact_lock(hashtextextended('family-otp:'||uid,0));
  if op='failed' then
    update nova_checkout.family_codes set closed=true,email_digest=null,phone_digest=null
     where owner_id=uid and challenge=challenge_id;
    return '{"state":"failed"}';
  end if;
  select lower(trim(u.email)),case when u.phone_confirmed_at is not null then nova_checkout.mobile_number(u.phone) end
    into login,trusted_phone from auth.users u where u.id=uid and u.email_confirmed_at is not null
      and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now());
  if nullif(login,'') is null or nm is null or length(full_nm) not between 2 and 120
     or rel is null or rel not in ('self','spouse','child','parent','sibling','grandparent','other')
     or sex_value not in ('male','female','other') or birth not between date '1900-01-01' and current_date
     or (mail is null and phone is null)
     or length(mail)>254 or mail !~ '^[^[:space:],;<>@"()]+@[^[:space:],;<>@"()]+[.][^[:space:],;<>@"()]+$'
     or phone !~ '^[6-9][0-9]{9}$' then return '{"state":"invalid"}'; end if;
  if purpose not in ('booking','mobile','reports','both')
    or (change_mobile and (mail is null or phone is null))
    or (ask_reports and (mail is null or rel='self' or mail=login))
    then return '{"state":"invalid"}'; end if;
  if editing is not null then
    select f.* into prior from public.family_members f
      where f.id=editing and f.account_user_id=uid for update;
    if not found then return '{"state":"invalid"}'; end if;
    prior_version:=prior.updated_at;
    -- Reuse only direct OTP proof, scoped to this member. Legacy rows
    -- and the second half of an on-file pair carry no independent proof.
    if nova_checkout.person_name(prior.full_name)=nm
       and (prior.date_of_birth is null or prior.date_of_birth=birth)
       and (prior.sex is null or prior.sex=sex_value) then
      confirmed_email:=prior.booking_email_verified and prior.email is not distinct from mail;
      confirmed_phone:=prior.booking_mobile_verified and prior.mobile is not distinct from phone;
    end if;
  end if;
  if exists(select from public.family_members f where f.account_user_id=uid and f.id is distinct from editing
    and nova_checkout.person_name(f.full_name)=nm and f.date_of_birth is not distinct from birth
    and (f.email=mail or f.mobile=phone))
    then return '{"state":"duplicate"}'; end if;

  -- A patient-editable profile field is not proof of phone ownership.
  if phone is not null then
    select nova_checkout.mobile_number(i.detail->>'phone') into linked_phone
      from nova_checkout.report_identity(uid,login,trusted_phone) i;
  end if;
  need_email:=mail is not null and mail<>login and not confirmed_email;
  need_phone:=phone is not null and phone is distinct from trusted_phone
    and phone is distinct from linked_phone and not confirmed_phone;

  -- Do not reveal a chart match or a second destination before proof.
  -- A saved, unchanged pair can reuse its original direct proof on edits.
  if editing is not null and prior.email=mail and prior.mobile=phone
     and (confirmed_email or confirmed_phone) then
    if nova_checkout.family_booking_pair(nm,mail,phone,birth,sex_value) then
      need_email:=false;
      need_phone:=false;
    end if;
  end if;
  -- Never silently upgrade a saved booking, an owner exception or an
  -- already-issued code. A requested number change needs both fresh proofs.
  if change_mobile and (mail<>login or (phone is distinct from trusted_phone and phone is distinct from linked_phone)) then
    confirmed_email:=false;
    confirmed_phone:=false;
    need_email:=true;
    need_phone:=true;
  end if;
  if ask_reports then
    confirmed_email:=false;
    need_email:=true;
  end if;
  if op='prepare' and (need_email or need_phone) then
    return jsonb_build_object('state','choose','email',need_email,'mobile',need_phone);
  end if;

  if purpose<>'booking' then
    select t.chart,t.snapshot,t.can_change into target_id,target_snapshot,can_update
      from nova_checkout.family_contact_chart(mail,nm,birth,sex_value,phone) t;
  end if;
  -- Keep outstanding booking-only codes valid during rollout. A change in
  -- purpose or in the patient record always requires a fresh challenge.
  bound:=sha256(convert_to((jsonb_build_array('staged',uid,login,editing,prior_version,full_nm,rel,
    birth,sex_value,mail,phone,need_email,need_phone) ||
    case when purpose='booking' then '[]'::jsonb
      else jsonb_build_array(purpose,target_id,target_snapshot,can_update) end)::text,'UTF8'));
  if op='finish' then
    select * into attempt from nova_checkout.family_codes
      where owner_id=uid and challenge=challenge_id and binding=bound and not closed
        and verified_at is null and attempts<5 and requested_at>now()-interval '10 minutes' for update;
    if not found then return '{"state":"expired"}'; end if;
    first_id:=attempt.first_challenge;
  elsif op='only' then
    first_id:=challenge_id;
  elsif op='next' then
    first_id:=nullif(entry->>'previous','')::uuid;
    if first_id is null then return '{"state":"invalid"}'; end if;
  end if;

  if first_id is not null then
    -- This receipt can only verify the same account, form and member version.
    -- It cannot be reused as a code or transferred to a different number.
    select * into first_code from nova_checkout.family_codes
      where owner_id=uid and challenge=first_id and binding=bound and not closed
        and first_challenge is null and verified_at>now()-interval '20 minutes' for update;
    if not found or not (need_email and need_phone) then return '{"state":"expired"}'; end if;
    confirmed_email:=first_code.email_key is not null;
    confirmed_phone:=first_code.phone_key is not null;
    if op='only' then
      if confirmed_email then phone:=null; else mail:=null; end if;
    elsif op='next' and first_code.verified_at<=now()-interval '10 minutes' then
      return '{"state":"expired"}';
    end if;
  end if;

  if op in ('start','next') and (need_email or need_phone) then
    sending_mail:=case when op='next' then not confirmed_email
      when need_email and need_phone then coalesce(entry->>'delivery',entry->>'preferred','email')<>'mobile'
      else need_email end;
    if ask_reports and op='start' and (not sending_mail or coalesce(entry#>>'{authorization,consent_ticket}','')!~'^[0-9a-f]{64}$')
      then return '{"state":"invalid"}'; end if;
    -- Never redirect a requested message to another channel.
    if entry->>'delivery' is not null and entry->>'delivery'<>(case when sending_mail then 'email' else 'mobile' end)
      then return '{"state":"expired"}'; end if;
    if coalesce(case when sending_mail then email_hash else phone_hash end,'')!~'^[0-9a-f]{64}$'
      then return '{"state":"invalid"}'; end if;
    if sending_mail then
      key_mail:=sha256(convert_to(mail,'UTF8'));
      perform pg_advisory_xact_lock(hashtextextended('family-mail:'||mail,0));
    else
      key_phone:=sha256(convert_to(phone,'UTF8'));
      perform pg_advisory_xact_lock(hashtextextended('family-phone:'||phone,0));
    end if;
    delete from nova_checkout.family_codes where requested_at<now()-interval '1 day';
    if (select count(*) from nova_checkout.family_codes where owner_id=uid and requested_at>now()-interval '15 minutes')>=5
       or (select count(*) from nova_checkout.family_codes where owner_id=uid)>=15
       or (select count(*) from nova_checkout.family_codes where email_key=key_mail or phone_key=key_phone)>=6
       or exists(select from nova_checkout.family_codes where (email_key=key_mail or phone_key=key_phone)
         and requested_at>now()-interval '60 seconds')
      then return '{"state":"limited"}'; end if;
    update nova_checkout.family_codes set closed=true,email_digest=null,phone_digest=null
      where owner_id=uid and not closed and challenge is distinct from first_id;
    insert into nova_checkout.family_codes(challenge,owner_id,binding,email_key,phone_key,
      email_digest,phone_digest,first_challenge,consent_ticket)
      values(challenge_id,uid,bound,key_mail,key_phone,case when sending_mail then email_hash end,
        case when not sending_mail then phone_hash end,first_id,
        case when ask_reports and sending_mail then entry#>>'{authorization,consent_ticket}' end);
    return jsonb_build_object('state','send','email',case when sending_mail then mail end,
      'mobile',case when not sending_mail then phone end) ||
      case when ask_reports and sending_mail then jsonb_build_object('requester',login) else '{}'::jsonb end;
  end if;

  if op='finish' then
    if not coalesce(case when attempt.email_key is not null then attempt.email_digest=email_hash
      else attempt.phone_digest=phone_hash end,false) then
      update nova_checkout.family_codes set attempts=attempts+1 where challenge=challenge_id;
      return jsonb_build_object('state',case when attempt.attempts>=4 then 'expired' else 'incorrect' end);
    end if;
    if attempt.email_key is not null then confirmed_email:=true; else confirmed_phone:=true; end if;
    if first_id is null and need_email and need_phone
      and not nova_checkout.family_booking_pair(nm,mail,phone,birth,sex_value) then
      update nova_checkout.family_codes set verified_at=now(),email_digest=null,phone_digest=null
        where challenge=challenge_id;
      return '{"state":"more"}';
    end if;
  end if;

  -- Only a completed two-channel proof can reach this branch. Lock and
  -- resolve again, so neither a parallel change nor a newly shared number
  -- can turn an earlier authorization into an update to a different chart.
  if change_mobile and op='finish' and first_id is not null
     and confirmed_email and confirmed_phone and target_id is not null and can_update then
    perform pg_advisory_xact_lock(hashtextextended('nova-registration:'||phone,0));
    lock table public.patients in share row exclusive mode;
    if not exists (select from nova_checkout.family_contact_chart(mail,nm,birth,sex_value,phone) t
        where t.can_change and t.chart=target_id and t.snapshot=target_snapshot)
      then return '{"state":"expired"}'; end if;
    insert into nova_checkout.family_mobile_changes(challenge,patient_id,requester,previous_key,replacement_key)
      select challenge_id,p.id,uid,sha256(convert_to(nova_checkout.mobile_number(p.mobile),'UTF8')),
        sha256(convert_to(phone,'UTF8'))
      from public.patients p where p.id=target_id;
    update public.patients set mobile=phone,normalized_mobile=phone,family_mobile_changed_at=now()
      where id=target_id;
    if not found then raise exception 'NOVA_PROFILE_CHANGED'; end if;
    mobile_updated:=true;
  end if;

  -- Consume the proof and invalidate outstanding resends in the same transaction.
  update nova_checkout.family_codes set closed=true,email_digest=null,phone_digest=null
    where owner_id=uid and not closed;
  if editing is null then
    insert into public.family_members(account_user_id,full_name,relation,sex,date_of_birth,email,mobile,
      booking_email_verified,booking_mobile_verified)
      values(uid,full_nm,rel,sex_value,birth,mail,phone,confirmed_email,confirmed_phone) returning id into saved;
  else
    update public.family_members set full_name=full_nm,relation=rel,sex=sex_value,date_of_birth=birth,
      email=mail,mobile=phone,booking_email_verified=confirmed_email,booking_mobile_verified=confirmed_phone
      where id=editing and account_user_id=uid returning id into saved;
  end if;
  -- A fresh code sent with explicit report-sharing terms to the registered
  -- email can authorize sharing. Never reuse an earlier booking verification.
  if ask_reports and target_id is not null and confirmed_email and mail is not null then
    consent_hash:=case when first_id is not null then first_code.consent_ticket else attempt.consent_ticket end;
    if consent_hash ~ '^[0-9a-f]{64}$' then
      perform pg_advisory_xact_lock(hashtextextended('family-chart:'||target_id,0));
      perform 1 from public.patients where id=target_id for share;
      select * into approval from nova_checkout.family_source(uid,saved);
      if found and approval.chart=target_id and approval.recipient=mail and approval.requester=login
        and exists (select from nova_checkout.family_contact_chart(mail,nm,birth,sex_value,phone) t
          where t.chart=target_id and (mobile_updated or t.snapshot=target_snapshot)) then
        insert into nova_checkout.family_permissions(member_id,owner_id,patient_id,binding,ticket_hash,approved_at)
          values(saved,uid,target_id,approval.fingerprint,consent_hash,now())
          on conflict(member_id) do update set binding=excluded.binding,patient_id=excluded.patient_id,
            owner_id=excluded.owner_id,ticket_hash=excluded.ticket_hash,requested_at=now(),approved_at=now();
        shared:=true;
      end if;
    end if;
  end if;
  return jsonb_build_object('state','saved','id',saved,'mobile_updated',mobile_updated,'reports_shared',shared);
end $$;

revoke all on function nova_checkout.verify_family_contact(text,uuid,jsonb,uuid,text,text)
  from public,anon,authenticated;
grant execute on function nova_checkout.verify_family_contact(text,uuid,jsonb,uuid,text,text) to service_role;

create or replace function nova_checkout.patient_for_order(p jsonb)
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
    -- Reuse linked accounts and verified changes. Never claim a new account.
    select array_agg(r.id) into candidates
      from public.patients r left join nova_checkout.patient_accounts a on a.patient_id=r.id
      where (a.patient_id is not null or r.family_mobile_changed_at is not null)
        and nova_checkout.mobile_number(r.mobile)=phone and nova_checkout.person_name(r.full_name)=person
        and (mail is null or lower(trim(r.email))=mail)
        and (born is null or r.date_of_birth is null or r.date_of_birth=born)
        and (r.gender is null or r.gender=p->>'sex');
    if cardinality(candidates)>1 then raise exception 'NOVA_PATIENT_AMBIGUOUS'; end if;
    -- A stale booking must not re-create the patient under a retired number.
    if candidates[1] is null and exists(
      select from nova_checkout.family_mobile_changes e join public.patients r on r.id=e.patient_id
       where e.previous_key=sha256(convert_to(phone,'UTF8'))
       and nova_checkout.person_name(r.full_name)=person
       and lower(trim(r.email))=mail and nova_checkout.mobile_number(r.mobile) is distinct from phone)
      then raise exception 'NOVA_PROFILE_CHANGED'; end if;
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
