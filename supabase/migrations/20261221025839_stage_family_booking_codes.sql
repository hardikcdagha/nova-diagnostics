-- Family is a booking address book. Never mutate a staff chart, infer a
-- report grant or relax the separate family_source/approval checks here.
alter table public.family_members
  add column booking_email_verified boolean not null default false,
  add column booking_mobile_verified boolean not null default false;

alter table nova_checkout.family_codes
  add column verified_at timestamptz,
  add column first_challenge uuid;

-- This helper runs inside the private save routine only. It has no public RPC.
create function nova_checkout.family_booking_pair(nm text, mail text, phone text, birth date, sex_value text)
returns boolean language sql stable security invoker set search_path='' as $$
  select count(*)=1 and coalesce(bool_and(
    ($4 is null or p.date_of_birth is null or $4=p.date_of_birth)
    and ($5 is null or p.gender is null or lower(p.gender)=$5)
  ),false) from public.patients p
    where nova_checkout.person_name(p.full_name)=$1
      and lower(trim(p.email))=$2 and nova_checkout.mobile_number(p.mobile)=$3;
$$;
revoke all on function nova_checkout.family_booking_pair(text,text,text,date,text)
  from public,anon,authenticated;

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
  if op='prepare' and (need_email or need_phone) then
    return jsonb_build_object('state','choose','email',need_email,'mobile',need_phone);
  end if;

  bound:=sha256(convert_to(jsonb_build_array('staged',uid,login,editing,prior_version,full_nm,rel,
    birth,sex_value,mail,phone,need_email,need_phone)::text,'UTF8'));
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
    -- A stale screen must never redirect a requested message elsewhere.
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
      email_digest,phone_digest,first_challenge)
      values(challenge_id,uid,bound,key_mail,key_phone,case when sending_mail then email_hash end,
        case when not sending_mail then phone_hash end,first_id);
    return jsonb_build_object('state','send','email',case when sending_mail then mail end,
      'mobile',case when not sending_mail then phone end);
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
  return jsonb_build_object('state','saved','id',saved);
end $$;

revoke all on function nova_checkout.verify_family_contact(text,uuid,jsonb,uuid,text,text)
  from public,anon,authenticated;
grant execute on function nova_checkout.verify_family_contact(text,uuid,jsonb,uuid,text,text) to service_role;
