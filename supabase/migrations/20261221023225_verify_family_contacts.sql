-- Family contacts can only be created or changed through the verified save.
-- Existing contacts, owner reads and owner deletes are preserved.
alter table public.family_members add column email text;
revoke insert,update on table public.family_members from public,anon,authenticated;
create trigger nova_family_email_changed after update of email on public.family_members
 for each row when (old.email is distinct from new.email)
 execute function nova_checkout.clear_family_permission();

-- A unique match by either contact can receive a separate *report* request.
-- Its destination always comes from the staff chart. An OTP never grants reports.
create or replace function nova_checkout.family_source(account uuid, member uuid)
returns table(chart uuid, recipient text, requester text, fingerprint bytea)
language sql stable strict set search_path='' as $$
 with matches as (
   select p.id,lower(nullif(trim(p.email),'')) mail,lower(trim(u.email)) requester,
     nova_checkout.person_name(p.full_name) nm,nova_checkout.mobile_number(p.mobile) phone,
     p.date_of_birth birth,lower(p.gender) gender,f.date_of_birth given_birth,f.sex given_sex,
     f.relation, count(*) over() hits
   from public.family_members f join auth.users u on u.id=f.account_user_id
   join public.patients p on nova_checkout.person_name(p.full_name)=nova_checkout.person_name(f.full_name)
     and (nova_checkout.mobile_number(p.mobile)=nova_checkout.mobile_number(f.mobile)
       or lower(trim(p.email))=nullif(lower(trim(f.email)),''))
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


-- Only keyed OTP digests and short-lived fingerprints are stored before save.
create table nova_checkout.family_codes (
  challenge uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  binding bytea not null,
  email_key bytea,
  phone_key bytea,
  email_digest text,
  phone_digest text,
  attempts integer not null default 0,
  requested_at timestamptz not null default now(),
  closed boolean not null default false
);
alter table nova_checkout.family_codes enable row level security;
revoke all on nova_checkout.family_codes from public,anon,authenticated;
create index family_codes_time on nova_checkout.family_codes(requested_at);
create index family_codes_owner on nova_checkout.family_codes(owner_id);

create function nova_checkout.verify_family_contact(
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
  match_count int;
  key_mail bytea;
  key_phone bytea;
  bound bytea;
  prior_version timestamptz;
  attempt nova_checkout.family_codes;
  saved uuid;
begin
  if uid is null or challenge_id is null or op not in ('start','finish','failed') or op is null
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
    select f.updated_at into prior_version from public.family_members f
      where f.id=editing and f.account_user_id=uid for update;
    if not found then return '{"state":"invalid"}'; end if;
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
  need_email:=mail is not null and mail<>login;
  need_phone:=phone is not null and phone is distinct from trusted_phone and phone is distinct from linked_phone;

  -- If both supplied contacts already belong to one exact patient, a code
  -- at either of those contacts is sufficient. A new contact needs its own proof.
  if need_email and need_phone then
    select count(*) into match_count from public.patients p
     where nova_checkout.person_name(p.full_name)=nm
       and lower(trim(p.email))=mail and nova_checkout.mobile_number(p.mobile)=phone
       and (p.date_of_birth is null or birth=p.date_of_birth)
       and (p.gender is null or sex_value is null or lower(p.gender)=sex_value);
    if match_count=1 then
      if entry->>'preferred'='mobile' then need_email:=false; else need_phone:=false; end if;
    end if;
  end if;
  bound:=sha256(convert_to(jsonb_build_array(uid,login,editing,prior_version,full_nm,rel,birth,sex_value,
      mail,phone,need_email,need_phone)::text,'UTF8'));
  if op='start' and (need_email or need_phone) then
    if (need_email and coalesce(email_hash,'')!~'^[0-9a-f]{64}$')
       or (need_phone and coalesce(phone_hash,'')!~'^[0-9a-f]{64}$')
       then return '{"state":"invalid"}'; end if;
    if need_email then
      key_mail:=sha256(convert_to(mail,'UTF8'));
      perform pg_advisory_xact_lock(hashtextextended('family-mail:'||mail,0));
    end if;
    if need_phone then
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
     where owner_id=uid and not closed;
    insert into nova_checkout.family_codes(challenge,owner_id,binding,email_key,phone_key,email_digest,phone_digest)
      values(challenge_id,uid,bound,key_mail,key_phone,case when need_email then email_hash end,
       case when need_phone then phone_hash end);
    return jsonb_build_object('state','send','email',case when need_email then mail end,
      'mobile',case when need_phone then phone end);
  end if;
  if op='finish' then
    select * into attempt from nova_checkout.family_codes
      where owner_id=uid and challenge=challenge_id and binding=bound and not closed
        and attempts<5 and requested_at>now()-interval '10 minutes' for update;
    if not found then return '{"state":"expired"}'; end if;
    if (need_email and attempt.email_digest is distinct from email_hash) or
       (need_phone and attempt.phone_digest is distinct from phone_hash) then
      update nova_checkout.family_codes set attempts=attempts+1 where challenge=challenge_id;
      return jsonb_build_object('state',case when attempt.attempts>=4 then 'expired' else 'incorrect' end);
    end if;
    update nova_checkout.family_codes set closed=true,email_digest=null,phone_digest=null where challenge=challenge_id;
  end if;
  if editing is null then
    insert into public.family_members(account_user_id,full_name,relation,sex,date_of_birth,email,mobile)
      values(uid,full_nm,rel,sex_value,birth,mail,phone) returning id into saved;
  else
    update public.family_members set full_name=full_nm,relation=rel,sex=sex_value,date_of_birth=birth,
      email=mail,mobile=phone where id=editing and account_user_id=uid returning id into saved;
  end if;
  return jsonb_build_object('state','saved','id',saved);
end $$;

create function public.nova_family_contact(
  op text,account uuid,entry jsonb,challenge_id uuid,email_hash text,phone_hash text)
returns jsonb language sql security invoker set search_path='' as $$
 select nova_checkout.verify_family_contact(op,account,entry,challenge_id,email_hash,phone_hash)
$$;
revoke all on function public.nova_family_contact(text,uuid,jsonb,uuid,text,text),
 nova_checkout.verify_family_contact(text,uuid,jsonb,uuid,text,text) from public,anon,authenticated;
grant execute on function public.nova_family_contact(text,uuid,jsonb,uuid,text,text),
 nova_checkout.verify_family_contact(text,uuid,jsonb,uuid,text,text) to service_role;
