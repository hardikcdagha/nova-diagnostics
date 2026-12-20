-- New patient-owned data. Neither addresses nor demographics belong in Auth tokens.
create table public.patient_details (
  owner_id uuid primary key default auth.uid() references auth.users on delete cascade,
  full_name text not null check (length(trim(full_name)) between 2 and 150),
  mobile text check (mobile ~ '^[6-9][0-9]{9}$'),
  birth_date date check (birth_date <= (now() at time zone 'Asia/Kolkata')::date),
  sex text check (sex in ('male','female','other'))
);
create table public.patient_addresses (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users on delete cascade,
  label text not null check(length(label) between 1 and 48),
  pincode text not null check(pincode ~ '^[1-9][0-9]{5}$'),
  house text not null, building text not null, locality text not null, landmark text
);
create index patient_addresses_owner on public.patient_addresses(owner_id);
alter table public.patient_details enable row level security;
alter table public.patient_addresses enable row level security;
revoke all on public.patient_details, public.patient_addresses from public, anon, authenticated;
grant select, insert, update, delete on public.patient_details,public.patient_addresses to authenticated;
create policy own_details on public.patient_details for all to authenticated
 using(owner_id=(select auth.uid())) with check(owner_id=(select auth.uid()));
create policy own_addresses on public.patient_addresses for all to authenticated
 using(owner_id=(select auth.uid())) with check(owner_id=(select auth.uid()));

create schema nova_checkout;
revoke all on schema nova_checkout from public,anon,authenticated;
grant usage on schema nova_checkout to anon,authenticated;
create table nova_checkout.drafts(
  owner_key text primary key, revision bigint not null default 1,
  contents jsonb not null, expires_at timestamptz not null
);
create index draft_expiry on nova_checkout.drafts(expires_at);
revoke all on nova_checkout.drafts from public,anon,authenticated;

-- Guest capability is random and unrelated to the account ID. Only selections
-- and quoted rates can be saved anonymously. No anonymous access to account drafts.
create function nova_checkout.cart(token uuid, expected bigint, changes jsonb, guest boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  k text;
  d nova_checkout.drafts;
  payload jsonb;
begin
  if guest or auth.uid() is null then
    if token is null then raise exception 'Guest key required'; end if;
    k:='guest/'||token;
  else
    k:='patient/'||auth.uid();
  end if;
  if changes is not null then
    if guest or changes->>'owner' is distinct from auth.uid()::text then raise exception 'DRAFT_CHANGED'; end if;
    if jsonb_typeof(changes)<>'object' or octet_length(changes::text)>15000
      or jsonb_typeof(changes->'selected') is distinct from 'array'
      or jsonb_typeof(changes->'prices') is distinct from 'object'
      or jsonb_array_length(changes->'selected')>100
      or exists(select from jsonb_array_elements_text(changes->'selected') x where x is null or x !~ '^[a-zA-Z0-9_-]{1,90}$')
      or exists(select from jsonb_each_text(changes->'prices') p where p.key !~ '^[a-zA-Z0-9_-]{1,90}$' or p.value !~ '^[0-9]{1,8}([.][0-9]{1,2})?$')
      then raise exception 'Invalid draft'; end if;
    payload:=case when k like 'guest/%' then jsonb_build_object('selected',changes->'selected','prices',changes->'prices')
                  else changes - 'owner' end;
    delete from nova_checkout.drafts where expires_at<=now();
    if expected=0 then
      insert into nova_checkout.drafts as dest(owner_key,contents,expires_at)
        values(k,payload,now()+interval '24 hours') on conflict do nothing returning * into d;
    else
      update nova_checkout.drafts set contents=payload,revision=revision+1,expires_at=now()+interval '24 hours'
       where owner_key=k and revision=expected returning * into d;
    end if;
    if not found then raise exception 'DRAFT_CHANGED'; end if;
  else
    select * into d from nova_checkout.drafts where owner_key=k and expires_at>now();
  end if;
  return jsonb_build_object('version',coalesce(d.revision,0),'data',coalesce(d.contents,'{}'::jsonb));
end $$;

-- One row is an explicitly released session. Home route capacity is shared
-- across the PINs on that row. No implicit recurring availability.
create table public.booking_windows (
  id uuid primary key default gen_random_uuid(),
  service text not null check(service in ('home','lab')),
  day date not null,
  window_label text not null,
  capacity int not null check(capacity between 1 and 250),
  pincodes text[] not null default '{}',
  test_codes text[] not null check(cardinality(test_codes)>0),
  collector text,
  cutoff_minutes int not null check(cutoff_minutes between 0 and 10080),
  is_open boolean not null default true,
  instructions text not null default '',
  check(service='lab' or (cardinality(pincodes)>0 and nullif(trim(collector),'') is not null)),
  check(window_label in ('6:30 to 7:30 am','7:30 to 8:30 am','8:30 to 9:30 am','9:30 to 10:30 am',
    '10:30 to 11:30 am','4:00 to 5:00 pm','5:00 to 6:00 pm'))
);
create unique index one_route_per_window on public.booking_windows(day,window_label,service,
  (case when service='lab' then '' else lower(trim(collector)) end));
alter table public.booking_windows enable row level security;
revoke all on public.booking_windows from public,anon,authenticated;
grant select,insert on public.booking_windows to authenticated;
grant update (is_open) on public.booking_windows to authenticated;
create policy schedule_staff on public.booking_windows for all to authenticated
 using ((select public.is_staff_or_admin())) with check ((select public.is_staff_or_admin()));

alter table public.home_collection_requests
  add column window_id uuid references public.booking_windows(id),
  add column change_before timestamptz,
  add column assigned_collector text,
  add column online_reference uuid unique,
  add column booking_contact_email text;
create index booked_window on public.home_collection_requests(window_id) where window_id is not null;

create function nova_checkout.starts(w public.booking_windows) returns timestamptz
language sql stable set search_path='' as $$
 select (w.day + ((split_part(w.window_label,' ',1)||' '||right(w.window_label,2))::time)) at time zone 'Asia/Kolkata'
$$;

create function nova_checkout.allowed(w public.booking_windows, mode text, pin text, codes text[]) returns boolean
language sql stable set search_path='' as $$
 select w.is_open and w.service=mode and w.day between (now() at time zone 'Asia/Kolkata')::date
  and (now() at time zone 'Asia/Kolkata')::date+6
  and nova_checkout.starts(w)>now()+make_interval(mins=>greatest(w.cutoff_minutes,90))
  and (mode='lab' or (pin=any(w.pincodes) and pin in ('400703','400705','400706','400709','400701')))
  and cardinality(codes)>0 and codes <@ w.test_codes
$$;

create function nova_checkout.windows(mode text,pin text,codes text[]) returns jsonb
language sql security definer stable set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',w.id,'day',w.day,'label',w.window_label,
   'cutoff',nova_checkout.starts(w)-make_interval(mins=>w.cutoff_minutes),'instructions',w.instructions)
   order by nova_checkout.starts(w)),'[]'::jsonb)
 from public.booking_windows w
 where nova_checkout.allowed(w,mode,pin,codes) and w.capacity>(
   select count(*) from public.home_collection_requests q where q.window_id=w.id and q.status<>'Cancelled')
$$;

-- Direct intake cannot forge a reservation or revive a released appointment.
create function nova_checkout.guard() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='INSERT' then
   new.window_id:=null;
   new.change_before:=null;
   new.assigned_collector:=null;
   new.online_reference:=null;
   new.booking_contact_email:=null;
   if exists(select from jsonb_array_elements(case when jsonb_typeof(new.items)='array' then new.items else '[]' end) x
       where x->>'slug'='full-body-checkup') then raise exception 'Enquiry only'; end if;
 elsif old.window_id is not null and
   ((new.window_id=old.window_id and (new.confirmed_date is distinct from old.confirmed_date or
      new.confirmed_time_slot is distinct from old.confirmed_time_slot)) or new.window_id is null
      or (old.status='Cancelled' and new.status<>'Cancelled')
      or (new.status='Cancelled' and old.status<>'Cancelled' and exists(
       select from public.lab_visits where home_collection_id=old.id and status<>'cancelled'))) then
   raise exception 'Use reschedule or create a new booking';
 end if;
 return new;
end $$;
create trigger booking_integrity before insert or update on public.home_collection_requests
 for each row execute function nova_checkout.guard();
-- All callers enter through one transaction. The existing price_request
-- trigger validates prices, times, patient ownership and address on INSERT.
create function nova_checkout.appointment(action text, request_key uuid, window_key uuid, payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  q public.home_collection_requests;
  w public.booking_windows;
  codes text[];
  uid uuid:=auth.uid();
  staff boolean:=coalesce(public.is_staff_or_admin(),false);
  creating boolean:=action='submit';
  manage boolean:=action in ('cancel','reschedule');
  w_start timestamptz;
begin
  if request_key is null or action is null or action not in ('submit','check','cancel','reschedule') then
    raise exception 'Invalid action';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(request_key::text,0));
  select * into q from public.home_collection_requests where id=request_key for update;
  if found then
    if q.online_reference is null or (q.account_user_id is distinct from uid and not (staff and manage))
      or (manage and uid is null) then raise exception 'Unavailable'; end if;
    if creating and (q.visit_mode is distinct from payload->>'visit_mode'
        or q.preferred_date is distinct from (payload->>'preferred_date')::date
        or q.preferred_time_slot is distinct from payload->>'preferred_time_slot'
        or q.full_name is distinct from trim(payload->>'full_name') or q.mobile is distinct from payload->>'mobile'
        or q.items is distinct from payload->'items') then raise exception 'ALREADY_SUBMITTED'; end if;
    if manage then
      if q.status='Cancelled' and action='cancel' then null;
      elsif q.status not in ('Confirmed','Viewed','New','Called') or
        exists(select from public.lab_visits where home_collection_id=q.id and status<>'cancelled')
        or (not staff and q.change_before is not null and now()>=q.change_before) then
        raise exception 'CHANGE_CLOSED';
      elsif action='cancel' then
        update public.home_collection_requests set status='Cancelled' where id=q.id returning * into q;
      elsif window_key is null or q.window_id is null then raise exception 'Choose a published slot';
      elsif window_key=q.window_id then manage:=false;
      end if;
    end if;
    creating:=false;
  elsif not creating then
    if action='check' then return null; end if;
    raise exception 'Unavailable';
  else
    if payload->>'owner' is distinct from uid::text or payload->>'consent' is distinct from 'true'
      or payload->>'visit_mode' is null or payload->>'visit_mode' not in ('lab','home')
      or nullif(trim(payload->>'full_name'),'') is null or length(payload->>'full_name')>150
      or payload->>'mobile' is null or jsonb_typeof(payload->'items') is distinct from 'array'
      or jsonb_array_length(payload->'items') not between 1 and 100
      or exists(select from jsonb_array_elements(payload->'items') x where nullif(x->>'code','') is null)
      or length(payload->>'notes')>700
      or exists (select from unnest(array[payload->>'contact_email',payload->>'report_email']) x
        where x<>'' and (length(x)>254 or x !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'))
       or octet_length(payload::text)>48000 then raise exception 'Check sign-in and consent'; end if;
    insert into public.home_collection_requests (id,account_user_id,family_member_id,full_name,mobile,email,
      patient_age,patient_sex,visit_mode,area_location,full_address,pincode,preferred_date,preferred_time_slot,
      items,test_package_required,notes,booking_source)
    values(request_key,uid,(payload->>'family_member_id')::uuid,trim(payload->>'full_name'),payload->>'mobile',
      nullif(payload->>'report_email',''),(payload->>'patient_age')::smallint,payload->>'patient_sex',
      payload->>'visit_mode',payload->>'area_location',payload->>'full_address',payload->>'pincode',
      (payload->>'preferred_date')::date,payload->>'preferred_time_slot',payload->'items',payload->>'test_package_required',
      payload->>'notes',case when uid is null then 'website' else 'website_account' end) returning * into q;
    update public.home_collection_requests set online_reference=gen_random_uuid(),
      booking_contact_email=nullif(payload->>'contact_email','') where id=q.id returning * into q;
  end if;
  if (creating and window_key is not null) or (manage and action='reschedule') then
    if q.booking_quote->>'total' is null then raise exception 'Quote required'; end if;
    select array_agg(line->>'code') into codes from jsonb_array_elements(q.booking_quote->'tests') line;
    select * into w from public.booking_windows where id=window_key for update;
    if not found or not coalesce(nova_checkout.allowed(w,q.visit_mode,q.pincode,codes),false)
      or (creating and (q.preferred_date<>w.day or q.preferred_time_slot<>w.window_label))
      or (select count(*) from public.home_collection_requests h where h.window_id=w.id and h.status<>'Cancelled')>=w.capacity
      then raise exception 'WINDOW_TAKEN'; end if;
    w_start:=nova_checkout.starts(w);
    update public.home_collection_requests set window_id=w.id,change_before=w_start-make_interval(mins=>w.cutoff_minutes),
      confirmed_date=w.day,confirmed_time_slot=w.window_label,status='Confirmed',confirmed_address=q.full_address,
      confirmed_test_package=q.test_package_required,assigned_collector=w.collector,patient_instructions=nullif(w.instructions,''),
      appointment_email_sent_at=null, appointment_email_last_error=null, appointment_email_sent_by=null
      where id=q.id returning * into q;
  end if;
  return jsonb_build_object('reference',q.online_reference,'status',q.status,
    'day',coalesce(q.confirmed_date,q.preferred_date),'label',coalesce(q.confirmed_time_slot,q.preferred_time_slot),
    'visit',q.visit_mode,'total',q.booking_quote->'total','instructions',q.patient_instructions,'cutoff',q.change_before);
end $$;

-- Do not expose the private functions or raw tables as PostgREST resources.
revoke all on all functions in schema nova_checkout from public,anon,authenticated;
grant execute on function nova_checkout.cart(uuid,bigint,jsonb,boolean),
 nova_checkout.windows(text,text,text[]),nova_checkout.appointment(text,uuid,uuid,jsonb) to anon,authenticated;
create function public.nova_cart(token uuid, expected bigint default null, changes jsonb default null, guest boolean default false)
returns jsonb language sql security invoker set search_path='' as $$
 select nova_checkout.cart(token,expected,changes,guest)
$$;
create function public.nova_windows(mode text,pin text,codes text[])
returns jsonb language sql security invoker stable set search_path='' as $$
 select nova_checkout.windows(mode,pin,codes)
$$;
create function public.nova_appointment(action text,request_key uuid,window_key uuid default null,payload jsonb default null)
returns jsonb language sql security invoker set search_path='' as $$
 select nova_checkout.appointment(action,request_key,window_key,payload)
$$;
revoke all on function public.nova_cart(uuid,bigint,jsonb,boolean),public.nova_windows(text,text,text[]),
  public.nova_appointment(text,uuid,uuid,jsonb) from public;
grant execute on function public.nova_cart(uuid,bigint,jsonb,boolean),public.nova_windows(text,text,text[]),
  public.nova_appointment(text,uuid,uuid,jsonb) to anon,authenticated;

-- The independent homepage needs only a count, never patient or test details.
create function public.nova_cart_size(token uuid)
returns integer language sql security invoker set search_path='' as $$
 select coalesce(jsonb_array_length(nova_checkout.cart(token,null,null,false)#>'{data,selected}'),0)
$$;
revoke all on function public.nova_cart_size(uuid) from public;
grant execute on function public.nova_cart_size(uuid) to anon, authenticated;

-- Keep a narrow patient-facing view of lab enquiries. Staff notes, uploaded
-- paths and any unverified historical email matches stay out of patient reads.
create table public.booking_reviews (
  id uuid primary key,
  owner_id uuid not null references auth.users on delete cascade,
  enquiry_id uuid unique references public.contact_enquiries on delete cascade,
  prescription_id uuid unique references public.prescription_requests on delete cascade,
  created_at timestamptz not null default now(),
  proposal jsonb,
  instructions text,
  accepted_at timestamptz,
  check (num_nonnulls(enquiry_id,prescription_id)=1)
);
create index booking_reviews_owner on public.booking_reviews(owner_id);
alter table public.booking_reviews enable row level security;
revoke all on public.booking_reviews from public,anon,authenticated;
grant select on public.booking_reviews to authenticated;
create policy read_own_review on public.booking_reviews for select to authenticated
 using(owner_id=(select auth.uid()) or (select public.is_staff_or_admin()));

create function nova_checkout.link_review() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is not null then
   insert into public.booking_reviews(id,owner_id,enquiry_id,prescription_id)
   values(new.id,auth.uid(),case when tg_table_name='contact_enquiries' then new.id end,
          case when tg_table_name='prescription_requests' then new.id end);
 end if;
 return new;
end $$;
revoke all on function nova_checkout.link_review() from public,anon,authenticated;
create trigger link_prescription after insert on public.prescription_requests for each row execute function nova_checkout.link_review();
create trigger link_quote after insert on public.contact_enquiries for each row
 when (new.inquiry_type='Package inquiry') execute function nova_checkout.link_review();

create function nova_checkout.review(ref uuid,codes text[],message text,approved jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 r public.booking_reviews;
 items jsonb;
begin
 if auth.uid() is null then raise exception 'Sign in required'; end if;
 select * into r from public.booking_reviews where id=ref for update;
 if not found then raise exception 'Unavailable'; end if;
 if approved is not null then
   if auth.uid()<>r.owner_id or approved is distinct from r.proposal then raise exception 'Review the latest quote'; end if;
   select array_agg(x->>'code') into codes from jsonb_array_elements(r.proposal) x;
 else
   if not coalesce(public.is_staff_or_admin(),false) or r.accepted_at is not null or
     nullif(trim(message),'') is null or length(message)>1000 then raise exception 'Unavailable'; end if;
 end if;
 select jsonb_agg(jsonb_build_object('code',code,'name',name,'price_inr',price_inr) order by code)
 into items from public.booking_catalogue where code=any(codes) and price_inr>0;
 if items is null or jsonb_array_length(items)<>cardinality(codes) then raise exception 'Check tests and prices'; end if;
 if approved is not null then
   if items<>approved then raise exception 'Price changed'; end if;
   update public.booking_reviews set accepted_at=coalesce(accepted_at,now()) where id=ref;
 else
   update public.booking_reviews set proposal=items,instructions=trim(message) where id=ref;
 end if;
 return items;
end $$;
create function public.nova_review(ref uuid,codes text[] default null,message text default null,approved jsonb default null)
returns jsonb language sql security invoker set search_path='' as $$
 select nova_checkout.review(ref,codes,message,approved)
$$;

-- Read-only payment projection. Cash, UPI, receipts and corrections stay in
-- the staff billing workflow. An invoice belongs to the linked booked visit.
create function nova_checkout.payments() returns table(booking_id uuid,total numeric,paid numeric)
language sql security definer stable set search_path='' as $$
 select h.id,i.total_inr::numeric,coalesce(sum(p.amount_inr),0)::numeric
 from public.home_collection_requests h join public.lab_visits v on v.home_collection_id=h.id
 join public.lab_invoices i on i.visit_id=v.id left join public.lab_payments p on p.invoice_id=i.id
 where h.account_user_id=auth.uid() and h.online_reference is not null and v.status<>'cancelled' and i.bill_to='patient'
 group by h.id,i.id,i.total_inr
$$;
create function public.nova_payments() returns table(booking_id uuid,total numeric,paid numeric)
language sql security invoker stable set search_path='' as $$ select * from nova_checkout.payments() $$;
revoke all on function nova_checkout.review(uuid,text[],text,jsonb),public.nova_review(uuid,text[],text,jsonb),
 nova_checkout.payments(),public.nova_payments() from public,anon;
grant execute on function nova_checkout.review(uuid,text[],text,jsonb),public.nova_review(uuid,text[],text,jsonb),
 nova_checkout.payments(),public.nova_payments() to authenticated;
