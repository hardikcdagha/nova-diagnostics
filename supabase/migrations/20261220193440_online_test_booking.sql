-- One intake queue, separate from registered orders and invoices. Existing
-- requests have no visit_mode and keep their original home-visit semantics.
create schema if not exists nova_booking_internal;
revoke all on schema nova_booking_internal from public, anon, authenticated;

-- A small, explicitly approved price list. Do not grant patients any access
-- to lab_tests, doctor/centre rates, referral fees or internal test details.
create table public.booking_catalogue (
  code text primary key,
  name text not null,
  sample_type text,
  category text,
  price_inr numeric(12,2) check (price_inr > 0)
);
alter table public.booking_catalogue enable row level security;
revoke all on public.booking_catalogue from public, anon, authenticated;
grant select on public.booking_catalogue to anon, authenticated;
create policy "Published booking prices" on public.booking_catalogue for select
  to anon, authenticated using (price_inr is not null);

-- A staff edit is already authorised on lab_tests. Only this trigger may
-- mirror it into the public projection. Never auto-publish a new test.
create function nova_booking_internal.sync_price() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op='DELETE' or new.code is distinct from old.code then
    delete from public.booking_catalogue where code=old.code;
  else
    update public.booking_catalogue set name=new.name, category=new.category,
      sample_type=new.sample_type, price_inr=case when new.is_active and new.price_inr>0 then new.price_inr end
    where code=old.code;
  end if;
  return null;
end $$;
revoke all on function nova_booking_internal.sync_price() from public,anon,authenticated;
create trigger sync_public_booking_rate after update of code,name,category,sample_type,price_inr,is_active or delete
  on public.lab_tests for each row execute function nova_booking_internal.sync_price();

insert into public.booking_catalogue(code,name,sample_type,category,price_inr)
select code,name,sample_type,category,case when is_active and price_inr>0 then price_inr end
from public.lab_tests where code in (
  'AEC_P','ALP','ANAEMP','ANCP','HCV','BHCG','BIOCHP','BSFPP','BLEEDP',
  'BTCT','BLOODGRP','UREA','UREABUN','CBC','CBCESR','CBCMP','CRP','DENAB',
  'NS1','DENPROF','DIABP','ESR','EXECP','FERR','FEVERP','FT3','FT4',
  'FTHYROID','GGT','GTT2','GTT3','FBS','PPBS','RBS','HB','HBA1C',
  'HBSAG','HDL','HIV','HHH','IRON','JAUNDP','KFT','TLC','LIPID',
  'LFT','MALAG','MP','OBESP','PS','PLT','PREOP','PTINR','PSA',
  'RA','RETIC','SEMEN','AMYL','BILI','CA','CL','TCHOL','CREAT',
  'ELEC','LIPASE','MG','PHOS','K','PROT','NA','TG','SGOT',
  'SGPT','STOOL','T3','T4','THYROID','TSH','TYPHIDOT','URIC','UPT',
  'URINE','VDRL','B12','VITD','WIDAL'
);

alter table public.home_collection_requests
  add column visit_mode text check (visit_mode in ('lab','home')),
  add column booking_quote jsonb;

-- Reject stale or duplicate lines instead of trusting a browser total. No
-- account ids, family permissions, sample sources or invoices are inferred
-- from a phone number. The existing account ownership guard remains active.
create function nova_booking_internal.price_request() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  item jsonb;
  rate public.booking_catalogue%rowtype;
  priced jsonb := '[]';
  labels text[] := '{}';
  codes text[] := '{}';
  subtotal numeric := 0;
  saving numeric := 0;
  complete boolean := true;
  window_start time;
begin
  if tg_op='UPDATE' then
    if new.visit_mode is distinct from old.visit_mode or new.booking_quote is distinct from old.booking_quote
      or (old.visit_mode is not null and new.items is distinct from old.items) then
      raise exception 'Original booking quote cannot be edited';
    end if;
    return new;
  end if;
  new.booking_quote := null;
  if new.visit_mode is null then return new; end if;
  if nullif(trim(new.full_name),'') is null or new.mobile !~ '^[6-9][0-9]{9}$'
    or new.patient_age is null or new.patient_sex is null then raise exception 'Check patient details'; end if;
  if new.account_user_id is distinct from auth.uid()
    or (new.booking_source='website_account' and auth.uid() is null) then
    raise exception 'Check signed-in account' using errcode='42501';
  end if;
  if new.family_member_id is not null and new.account_user_id is null then
    raise exception 'Family bookings need an account' using errcode='42501';
  end if;
  new.status := 'New';
  new.booking_source := case when new.account_user_id is null then 'website' else 'website_account' end;
  new.staff_notes := null;
  new.confirmed_date := null;
  new.confirmed_time_slot := null;
  new.confirmed_address := null;
  new.confirmed_test_package := null;
  new.fasting_instructions := null;
  new.patient_instructions := null;
  new.appointment_email_sent_at := null;
  new.appointment_email_sent_by := null;
  new.appointment_email_last_error := null;
  new.created_at := now();
  new.updated_at := now();
  if new.preferred_date is null or new.preferred_date not between (now() at time zone 'Asia/Kolkata')::date
     and (now() at time zone 'Asia/Kolkata')::date + 6
     or nullif(trim(new.preferred_time_slot),'') is null then
    raise exception 'Choose a new visit date';
  end if;
  window_start := case new.preferred_time_slot
    when '6:30 to 7:30 am' then time '06:30' when '7:30 to 8:30 am' then time '07:30'
    when '8:30 to 9:30 am' then time '08:30' when '9:30 to 10:30 am' then time '09:30'
    when '10:30 to 11:30 am' then time '10:30' when '4:00 to 5:00 pm' then time '16:00'
    when '5:00 to 6:00 pm' then time '17:00' end;
  if window_start is null or new.preferred_date + window_start <= (now() at time zone 'Asia/Kolkata') + interval '90 minutes' then
    raise exception 'Choose a new visit date';
  end if;
  if new.visit_mode='lab' then
    new.area_location := 'Nova Diagnostics, Vashi';
    new.full_address := 'Shop No. 27, Daffodils CHS, Plot No 1-1 & 1-2, Sector-14, Vashi, Navi Mumbai - 400703, Maharashtra, India';
    new.pincode := null;
  elsif new.pincode is null or new.pincode not in ('400703','400705','400706','400709','400701')
      or nullif(trim(new.full_address),'') is null then
    raise exception 'Check home collection address';
  end if;
  if new.items is null or jsonb_typeof(new.items)<>'array' or jsonb_array_length(new.items)>110 then
    raise exception 'Invalid booking selection';
  end if;
  if jsonb_array_length(new.items)=0 then return new; end if; -- callback or prescription
  for item in select value from jsonb_array_elements(new.items) loop
    if item->>'code' is null then
      -- A website package without an approved price is an enquiry.
      if coalesce(item->>'slug','') not in ('basic-health-check','full-body-checkup','diabetes-care-package',
        'thyroid-care-package','senior-citizen-health-check','womens-wellness-package','fever-and-infection-panel',
        'heart-health-package','vitamin-deficiency-check','fever-panel') or nullif(trim(item->>'name'),'') is null then
        raise exception 'BOOKING_PRICE_CHANGED';
      end if;
      complete := false;
      labels := array_append(labels,left(item->>'name',120));
      continue;
    end if;
    select * into rate from public.booking_catalogue where code=item->>'code' and price_inr>0;
    if not found or rate.price_inr is distinct from (item->>'price_inr')::numeric
      or rate.code=any(codes) then raise exception 'BOOKING_PRICE_CHANGED'; end if;
    codes := array_append(codes,rate.code);
    labels := array_append(labels,rate.name);
    priced := priced || jsonb_build_object('code',rate.code,'name',rate.name,'price_inr',rate.price_inr);
    subtotal := subtotal + rate.price_inr;
  end loop;
  if new.visit_mode='lab' and subtotal>=500 then saving := least(100, round(subtotal * 0.05,2)); end if;
  new.test_package_required := array_to_string(labels,', ');
  new.booking_quote := jsonb_build_object('tests',priced,'subtotal',subtotal,'discount',saving,
    'collection_fee',0,'total',case when complete then subtotal-saving end);
  return new;
end $$;
revoke all on function nova_booking_internal.price_request() from public,anon,authenticated;
create trigger price_request before insert or update of visit_mode,booking_quote,items
on public.home_collection_requests for each row execute function nova_booking_internal.price_request();

-- Serialise two desks registering the same online booking. Registration,
-- invoice and collection status commit together in the existing lab RPC.
create function nova_booking_internal.register_request() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  requested_mode text;
  current_status text;
begin
  select visit_mode, status into requested_mode, current_status
    from public.home_collection_requests where id=new.home_collection_id for update;
  if requested_mode is null then return new; end if;
  if current_status in ('Cancelled','Completed','No Response') or new.sample_source is distinct from requested_mode then
    raise exception 'Check the visit type and status in Test bookings before registering.';
  end if;
  if exists (select 1 from public.lab_visits where home_collection_id=new.home_collection_id and status <> 'cancelled') then
    raise exception 'Already registered. Open the existing order from Test bookings.';
  end if;
  if new.collected_at is not null then
    update public.home_collection_requests set status='Sample Collected' where id=new.home_collection_id;
  end if;
  return new;
end $$;
revoke all on function nova_booking_internal.register_request() from public,anon,authenticated;
create trigger register_online_booking before insert on public.lab_visits
  for each row when (new.home_collection_id is not null) execute function nova_booking_internal.register_request();
