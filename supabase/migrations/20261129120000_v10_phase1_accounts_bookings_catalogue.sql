-- Nova Diagnostics v10, phase 1: family members, linked bookings, catalogue,
-- service areas and collection windows.
--
-- Additive only. No existing row is changed or removed, no existing policy is
-- dropped, and every statement can be re-run safely.
--
-- Depends on objects that already exist in production:
--   public.is_staff_or_admin()          staff check used by current RLS
--   public.home_collection_requests     bookings table the website inserts into
--
-- Apply with the Supabase CLI against project ciljgpxxlbowiicopmdk
-- (see supabase/migrations/README.md).

begin;

-- ---------------------------------------------------------------------------
-- Shared trigger: keep updated_at current
-- ---------------------------------------------------------------------------
create or replace function public.nova_touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 1. Catalogue: tests and packages with owner-confirmed prices
--    Prices stay NULL until the owner confirms them; the website shows
--    "Price on booking" for NULL.
-- ---------------------------------------------------------------------------
create table if not exists public.catalogue_items (
  slug            text primary key check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  kind            text not null check (kind in ('test', 'package')),
  name            text not null check (length(btrim(name)) > 0),
  category        text,
  sample_type     text,
  fasting         text,
  report_time     text,
  price_inr       numeric(10, 2) check (price_inr is null or price_inr >= 0),
  mrp_inr         numeric(10, 2) check (mrp_inr is null or mrp_inr >= 0),
  home_collection boolean not null default true,
  is_active       boolean not null default true,
  sort_order      integer not null default 100,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint catalogue_price_not_above_mrp check (price_inr is null or mrp_inr is null or price_inr <= mrp_inr)
);

drop trigger if exists catalogue_items_touch on public.catalogue_items;
create trigger catalogue_items_touch before update on public.catalogue_items
  for each row execute function public.nova_touch_updated_at();

alter table public.catalogue_items enable row level security;

drop policy if exists "catalogue: anyone reads active items" on public.catalogue_items;
create policy "catalogue: anyone reads active items" on public.catalogue_items
  for select to anon, authenticated
  using (is_active);

drop policy if exists "catalogue: staff read all" on public.catalogue_items;
create policy "catalogue: staff read all" on public.catalogue_items
  for select to authenticated
  using (public.is_staff_or_admin());

drop policy if exists "catalogue: staff manage" on public.catalogue_items;
create policy "catalogue: staff manage" on public.catalogue_items
  for all to authenticated
  using (public.is_staff_or_admin())
  with check (public.is_staff_or_admin());

grant select on public.catalogue_items to anon, authenticated;
grant insert, update, delete on public.catalogue_items to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Service areas (pincodes) for home collection
-- ---------------------------------------------------------------------------
create table if not exists public.service_areas (
  pincode            text primary key check (pincode ~ '^[1-9][0-9]{5}$'),
  area_name          text not null,
  collection_fee_inr numeric(10, 2) check (collection_fee_inr is null or collection_fee_inr >= 0),
  is_active          boolean not null default true,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

drop trigger if exists service_areas_touch on public.service_areas;
create trigger service_areas_touch before update on public.service_areas
  for each row execute function public.nova_touch_updated_at();

alter table public.service_areas enable row level security;

drop policy if exists "areas: anyone reads active" on public.service_areas;
create policy "areas: anyone reads active" on public.service_areas
  for select to anon, authenticated
  using (is_active);

drop policy if exists "areas: staff read all" on public.service_areas;
create policy "areas: staff read all" on public.service_areas
  for select to authenticated
  using (public.is_staff_or_admin());

drop policy if exists "areas: staff manage" on public.service_areas;
create policy "areas: staff manage" on public.service_areas
  for all to authenticated
  using (public.is_staff_or_admin())
  with check (public.is_staff_or_admin());

grant select on public.service_areas to anon, authenticated;
grant insert, update, delete on public.service_areas to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Collection windows and capacity
-- ---------------------------------------------------------------------------
create table if not exists public.collection_windows (
  id            uuid primary key default gen_random_uuid(),
  label         text not null,
  starts_at     time not null,
  ends_at       time not null,
  -- ISO weekdays the window runs on: 1 = Monday ... 7 = Sunday
  weekdays      smallint[] not null default '{1,2,3,4,5,6,7}',
  capacity      integer not null default 4 check (capacity >= 0),
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint collection_window_order check (ends_at > starts_at),
  constraint collection_window_weekdays check (weekdays <@ '{1,2,3,4,5,6,7}'::smallint[])
);

drop trigger if exists collection_windows_touch on public.collection_windows;
create trigger collection_windows_touch before update on public.collection_windows
  for each row execute function public.nova_touch_updated_at();

alter table public.collection_windows enable row level security;

drop policy if exists "windows: anyone reads active" on public.collection_windows;
create policy "windows: anyone reads active" on public.collection_windows
  for select to anon, authenticated
  using (is_active);

drop policy if exists "windows: staff read all" on public.collection_windows;
create policy "windows: staff read all" on public.collection_windows
  for select to authenticated
  using (public.is_staff_or_admin());

drop policy if exists "windows: staff manage" on public.collection_windows;
create policy "windows: staff manage" on public.collection_windows
  for all to authenticated
  using (public.is_staff_or_admin())
  with check (public.is_staff_or_admin());

grant select on public.collection_windows to anon, authenticated;
grant insert, update, delete on public.collection_windows to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Family members on a patient account
-- ---------------------------------------------------------------------------
create table if not exists public.family_members (
  id              uuid primary key default gen_random_uuid(),
  account_user_id uuid not null references auth.users (id) on delete cascade,
  full_name       text not null check (length(btrim(full_name)) between 2 and 120),
  relation        text not null default 'other'
                  check (relation in ('self', 'spouse', 'child', 'parent', 'sibling', 'grandparent', 'other')),
  date_of_birth   date check (date_of_birth is null or date_of_birth between date '1900-01-01' and current_date),
  sex             text check (sex is null or sex in ('female', 'male', 'other')),
  mobile          text check (mobile is null or mobile ~ '^[6-9][0-9]{9}$'),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index if not exists family_members_account_idx on public.family_members (account_user_id);

drop trigger if exists family_members_touch on public.family_members;
create trigger family_members_touch before update on public.family_members
  for each row execute function public.nova_touch_updated_at();

alter table public.family_members enable row level security;

drop policy if exists "family: owner reads" on public.family_members;
create policy "family: owner reads" on public.family_members
  for select to authenticated
  using (account_user_id = (select auth.uid()) or public.is_staff_or_admin());

drop policy if exists "family: owner adds" on public.family_members;
create policy "family: owner adds" on public.family_members
  for insert to authenticated
  with check (account_user_id = (select auth.uid()));

drop policy if exists "family: owner edits" on public.family_members;
create policy "family: owner edits" on public.family_members
  for update to authenticated
  using (account_user_id = (select auth.uid()))
  with check (account_user_id = (select auth.uid()));

drop policy if exists "family: owner removes" on public.family_members;
create policy "family: owner removes" on public.family_members
  for delete to authenticated
  using (account_user_id = (select auth.uid()));

grant select, insert, update, delete on public.family_members to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Bookings: optional link to the account and family member, plus the
--    structured fields the new booking flow collects. All nullable, so the
--    existing form and existing rows are unaffected.
-- ---------------------------------------------------------------------------
alter table public.home_collection_requests
  add column if not exists account_user_id  uuid references auth.users (id) on delete set null,
  add column if not exists family_member_id uuid references public.family_members (id) on delete set null,
  add column if not exists pincode          text,
  add column if not exists patient_age      smallint,
  add column if not exists patient_sex      text,
  add column if not exists items            jsonb,
  add column if not exists booking_source   text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'hcr_pincode_format') then
    alter table public.home_collection_requests
      add constraint hcr_pincode_format check (pincode is null or pincode ~ '^[1-9][0-9]{5}$') not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'hcr_patient_age_range') then
    alter table public.home_collection_requests
      add constraint hcr_patient_age_range check (patient_age is null or patient_age between 0 and 120) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'hcr_patient_sex_values') then
    alter table public.home_collection_requests
      add constraint hcr_patient_sex_values check (patient_sex is null or patient_sex in ('female', 'male', 'other')) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'hcr_items_is_array') then
    alter table public.home_collection_requests
      add constraint hcr_items_is_array check (items is null or jsonb_typeof(items) = 'array') not valid;
  end if;
end;
$$;

-- Whatever insert policy lets a row in (including the existing public one),
-- a booking can only be linked to the caller's own account. Website visitors
-- who are not signed in always create unlinked bookings.
create or replace function public.nova_guard_booking_link()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
begin
  if coalesce(auth.role(), '') = 'service_role' then
    return new;
  end if;
  if caller is null then
    new.account_user_id := null;
    new.family_member_id := null;
    return new;
  end if;
  if public.is_staff_or_admin() then
    return new;
  end if;
  if new.account_user_id is distinct from caller and new.account_user_id is not null then
    raise exception 'A booking can only be linked to your own account' using errcode = '42501';
  end if;
  if new.family_member_id is not null and not exists (
    select 1 from public.family_members f where f.id = new.family_member_id and f.account_user_id = caller
  ) then
    raise exception 'That family member is not on your account' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists hcr_guard_booking_link on public.home_collection_requests;
create trigger hcr_guard_booking_link
  before insert or update of account_user_id, family_member_id on public.home_collection_requests
  for each row execute function public.nova_guard_booking_link();

create index if not exists hcr_account_user_idx on public.home_collection_requests (account_user_id)
  where account_user_id is not null;

-- A signed-in patient sees only bookings made from their own account.
-- (Matching by typed email is deliberately not used: anyone can type any email.)
drop policy if exists "bookings: account owner reads own" on public.home_collection_requests;
create policy "bookings: account owner reads own" on public.home_collection_requests
  for select to authenticated
  using (account_user_id is not null and account_user_id = (select auth.uid()));

-- A signed-in patient may create a booking linked to their own account only,
-- for themselves or one of their own family members.
drop policy if exists "bookings: account owner creates own" on public.home_collection_requests;
create policy "bookings: account owner creates own" on public.home_collection_requests
  for insert to authenticated
  with check (
    account_user_id = (select auth.uid())
    and (
      family_member_id is null
      or exists (
        select 1 from public.family_members f
        where f.id = family_member_id and f.account_user_id = (select auth.uid())
      )
    )
  );

grant select, insert on public.home_collection_requests to authenticated;

commit;
