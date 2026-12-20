-- One IST calendar with independent two-person lab and field teams.
-- A lane is a staff position on the rota, never an assumed staff identity.
lock table public.booking_windows in access exclusive mode;
do $$begin
 if exists(select from public.booking_windows) or exists(
    select from public.home_collection_requests where status not in ('Cancelled','Completed')
    and greatest(confirmed_date,preferred_date)>=(now() at time zone 'Asia/Kolkata')::date
 ) then raise exception 'Review existing appointments before switching schedules'; end if;
end $$;

create function nova_checkout.label(m int, step_minutes int) returns text
language sql immutable strict set search_path='' as $$
 select to_char(time '00:00'+make_interval(mins=>m),'FMHH12:MI am') || ' to ' ||
        to_char(time '00:00'+make_interval(mins=>m+step_minutes),'FMHH12:MI am')
$$;

-- Validate complete intervals, including the am/pm transition at noon.
create function nova_checkout.slot_start(d date, mode text, label text) returns time
language sql immutable strict set search_path='' as $$
 select (time '00:00' + make_interval(mins=>m))
 from (values ('lab',15),('home',60)) t(service,step_minutes)
 cross join lateral generate_series(480,(case when extract(isodow from d)=7 then 780 else 1320 end)-step_minutes,step_minutes) m
 where service=mode and nova_checkout.label(m,step_minutes)=label
$$;
revoke all on function nova_checkout.label(int,int),nova_checkout.slot_start(date,text,text) from public;
grant execute on function nova_checkout.label(int,int),nova_checkout.slot_start(date,text,text) to anon,authenticated;

alter table public.booking_windows
 drop constraint booking_windows_window_label_check,
 add column blocked_lanes smallint[] not null default '{}' check(blocked_lanes <@ array[1,2]::smallint[]),
 add constraint in_business_hours check(nova_checkout.slot_start(day,service,window_label) is not null),
 add constraint two_people check(capacity=2),
 add constraint one_team_slot unique(day,service,window_label);
revoke insert on public.booking_windows from authenticated;
alter table public.home_collection_requests add column staff_lane smallint check(staff_lane between 1 and 2);
create unique index one_reservation_per_staff_slot on public.home_collection_requests(window_id,staff_lane)
 where window_id is not null and status is distinct from 'Cancelled';

create or replace function nova_checkout.starts(w public.booking_windows) returns timestamptz
language sql stable set search_path='' as $$
 select (w.day + split_part(w.window_label,' to ',1)::time) at time zone 'Asia/Kolkata'
$$;

-- Populate missing days on first access after Indian midnight. Overlapping
-- refreshes never overwrite staff blocks, existing bookings or closed slots.
create function nova_checkout.ensure_week() returns void
language plpgsql security definer set search_path='' as $$
declare
 first_day date:=(now() at time zone 'Asia/Kolkata')::date;
 codes text[];
begin
 -- 6 x 14 hours + Sunday 5 hours, each with 4 lab starts and 1 home start.
 if (select count(*) from public.booking_windows where day between first_day and first_day+6)=445 then return; end if;
 select array_agg(code order by code) into codes from public.booking_catalogue where price_inr>0;
 insert into public.booking_windows(service,day,window_label,capacity,pincodes,test_codes,collector,cutoff_minutes)
 select service,first_day+n,nova_checkout.label(m,step_minutes),2,
   case when service='home' then array['400703','400705','400706','400709','400701'] else '{}'::text[] end,
   codes,case when service='home' then 'Home team' end,90
 from generate_series(0,6) n
 cross join (values ('lab',15),('home',60)) t(service,step_minutes)
 cross join lateral generate_series(480,
   (case when extract(isodow from first_day+n)=7 then 780 else 1320 end)-step_minutes,step_minutes) m
 order by n,service,m on conflict(day,service,window_label) do nothing;
end $$;
revoke all on function nova_checkout.ensure_week() from public,anon,authenticated;
select nova_checkout.ensure_week();

-- Preserve all price, ownership and consent checks from online_test_booking.
create or replace function nova_booking_internal.price_request() returns trigger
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
  window_start := nova_checkout.slot_start(new.preferred_date,new.visit_mode,new.preferred_time_slot);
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

create function nova_checkout.free_lane(w public.booking_windows, except_id uuid) returns smallint
language sql volatile set search_path='' as $$
 select i::smallint from generate_series(1,w.capacity) i
 where not i=any(w.blocked_lanes) and not exists(
   select from public.home_collection_requests r where r.window_id=w.id
    and r.status is distinct from 'Cancelled' and r.id is distinct from except_id and r.staff_lane=i)
 order by i limit 1
$$;
revoke all on function nova_checkout.free_lane(public.booking_windows,uuid) from public,anon,authenticated;

create or replace function nova_checkout.windows(mode text,pin text,codes text[]) returns jsonb
language plpgsql security definer volatile set search_path='' as $$
begin
 perform nova_checkout.ensure_week();
 return (select coalesce(jsonb_agg(jsonb_build_object('id',w.id,'day',w.day,'label',w.window_label,
   'cutoff',nova_checkout.starts(w)-make_interval(mins=>w.cutoff_minutes),'instructions',w.instructions)
   order by nova_checkout.starts(w)),'[]'::jsonb)
   from public.booking_windows w
   where w.day between (now() at time zone 'Asia/Kolkata')::date and (now() at time zone 'Asia/Kolkata')::date+6
    and nova_checkout.allowed(w,mode,pin,codes) and nova_checkout.free_lane(w,null) is not null);
end $$;
alter function public.nova_windows(text,text,text[]) volatile;

-- A stale client must never silently create an unreserved online request.
create or replace function public.nova_appointment(action text,request_key uuid,window_key uuid default null,payload jsonb default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
begin
 if action='submit' and window_key is null then raise exception 'WINDOW_TAKEN'; end if;
 return nova_checkout.appointment(action,request_key,window_key,payload);
end $$;

-- Serialise confirmations, moves and staff blocks on the same row. Status
-- changes retain the lane for history. Cancellation releases it immediately.
create function nova_checkout.reserve_lane() returns trigger
language plpgsql security definer set search_path='' as $$
declare
 w public.booking_windows;
 first_day date:=(now() at time zone 'Asia/Kolkata')::date;
begin
 if tg_op='INSERT' then
   new.staff_lane:=null;
   return new;
 end if;
 new.staff_lane:=old.staff_lane;
 if new.window_id is null and new.status='Confirmed' and
    (old.status is distinct from new.status or old.confirmed_date is distinct from new.confirmed_date
      or old.confirmed_time_slot is distinct from new.confirmed_time_slot) then
   -- A manual confirmation of an older request consumes the same capacity.
   perform nova_checkout.ensure_week();
   select * into w from public.booking_windows where day=new.confirmed_date
    and window_label=new.confirmed_time_slot and service=coalesce(new.visit_mode,'home') for update;
   if not found then raise exception 'Select an available appointment time'; end if;
   new.window_id:=w.id;
 elsif new.window_id is distinct from old.window_id then
   select * into w from public.booking_windows where id=new.window_id for update;
 else
   new.assigned_collector:=old.assigned_collector;
   return new;
 end if;
 if w.id is null or not w.is_open or w.day not between first_day and first_day+6
  or new.status is distinct from 'Confirmed' or w.day is distinct from new.confirmed_date
  or w.service is distinct from coalesce(new.visit_mode,'home') or w.window_label is distinct from new.confirmed_time_slot
  or nova_checkout.starts(w)<=now()+make_interval(mins=>greatest(w.cutoff_minutes,90))
  then raise exception 'WINDOW_TAKEN'; end if;
 new.staff_lane:=nova_checkout.free_lane(w,new.id);
 if new.staff_lane is null then raise exception 'WINDOW_TAKEN'; end if;
 new.change_before:=nova_checkout.starts(w)-make_interval(mins=>greatest(w.cutoff_minutes,90));
 new.assigned_collector:=case when w.service='home' then 'Collector '||new.staff_lane end;
 return new;
end $$;
revoke all on function nova_checkout.reserve_lane() from public,anon,authenticated;
create trigger reserve_lane before insert or update on public.home_collection_requests
 for each row execute function nova_checkout.reserve_lane();

-- Only staff see assignment references. Set an explicit block state so
-- a retried request cannot undo its own change.
create function nova_checkout.staff_day(target_day date,slot_id uuid,lane int,blocked boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 w public.booking_windows;
 first_day date:=(now() at time zone 'Asia/Kolkata')::date;
begin
 if not coalesce(public.is_staff_or_admin(),false) then raise exception 'Unavailable' using errcode='42501'; end if;
 if target_day is null or target_day not between first_day and first_day+6 then raise exception 'Check date'; end if;
 perform nova_checkout.ensure_week();
 if slot_id is not null then
   select * into w from public.booking_windows where id=slot_id and day=target_day for update;
   if not found or lane is null or lane not between 1 and 2 or blocked is null or
     nova_checkout.starts(w)<=now()+make_interval(mins=>greatest(w.cutoff_minutes,90))
     then raise exception 'Check slot'; end if;
   if exists(select from public.home_collection_requests r where r.window_id=w.id and
      r.staff_lane=lane and r.status is distinct from 'Cancelled') then raise exception 'WINDOW_TAKEN'; end if;
   update public.booking_windows set blocked_lanes=case
    when not blocked then array_remove(blocked_lanes,lane::smallint)
    when lane=any(blocked_lanes) then blocked_lanes
    else array_append(blocked_lanes,lane::smallint) end where id=slot_id;
 end if;
 return (select jsonb_agg(jsonb_build_object('id',s.id,'service',s.service,'label',s.window_label,
   'closed',not s.is_open or nova_checkout.starts(s)<=now()+make_interval(mins=>greatest(s.cutoff_minutes,90)),
   'blocked',s.blocked_lanes,'booked',coalesce((select jsonb_object_agg(r.staff_lane,r.id)
     from public.home_collection_requests r where r.window_id=s.id and r.status is distinct from 'Cancelled'
       and r.staff_lane is not null),'{}'::jsonb)) order by nova_checkout.starts(s),s.service)
   from public.booking_windows s where s.day=target_day);
end $$;
create function public.nova_staff_day(target_day date,slot_id uuid default null,lane int default null,blocked boolean default null)
returns jsonb language sql security invoker set search_path='' as $$
 select nova_checkout.staff_day(target_day,slot_id,lane,blocked)
$$;
revoke all on function nova_checkout.staff_day(date,uuid,int,boolean),public.nova_staff_day(date,uuid,int,boolean)
 from public,anon,authenticated;
grant execute on function nova_checkout.staff_day(date,uuid,int,boolean),public.nova_staff_day(date,uuid,int,boolean)
 to authenticated;
