-- Nova Lab: the lab's own reporting system (replaces EzyReport over time).
--
-- Test master   lab_parameters, lab_reference_ranges, lab_panels,
--               lab_panel_parameters, lab_tests, lab_test_components,
--               lab_price_lists, lab_test_prices
-- People        lab_doctors (referring), lab_centres (collection centres)
-- Daily work    lab_visits (one per registration, has the lab number),
--               lab_visit_tests (tests ordered), lab_results, lab_result_history
-- Money         lab_invoices, lab_payments
--
-- Staff only. Every table is closed to the public and to patients. Only staff
-- with role 'admin' in staff_users (the pathologists) can verify results or
-- change a verified result, and every change to a result is kept in
-- lab_result_history. Additive: nothing existing is changed.
--
-- Depends on: public.is_staff_or_admin(), public.staff_users, public.patients,
-- public.reports, public.home_collection_requests.

begin;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function public.nova_touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Pathologist check: an active staff user with role 'admin'.
create or replace function public.lab_is_pathologist()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.staff_users s
    where s.user_id = auth.uid() and s.role = 'admin' and coalesce(s.active, true)
  );
$$;
revoke execute on function public.lab_is_pathologist() from public, anon;
grant execute on function public.lab_is_pathologist() to authenticated;

-- Gap-free daily and monthly counters for lab and bill numbers.
create table if not exists public.lab_counters (
  key  text primary key,
  last integer not null default 0
);
alter table public.lab_counters enable row level security;
-- No policies: only the security-definer function below touches it.

create or replace function public.lab_next_number(kind text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  ist  timestamp := now() at time zone 'Asia/Kolkata';
  k    text;
  n    integer;
begin
  if not public.is_staff_or_admin() then
    raise exception 'Staff only' using errcode = '42501';
  end if;
  if kind = 'lab' then
    k := 'lab:' || to_char(ist, 'YYMMDD');
  elsif kind = 'bill' then
    k := 'bill:' || to_char(ist, 'YYMM');
  else
    raise exception 'Unknown counter %', kind;
  end if;
  insert into public.lab_counters as c (key, last) values (k, 1)
    on conflict (key) do update set last = c.last + 1
    returning last into n;
  if kind = 'lab' then
    return to_char(ist, 'YYMMDD') || '-' || lpad(n::text, 3, '0');
  end if;
  return 'B' || to_char(ist, 'YYMM') || '-' || lpad(n::text, 4, '0');
end;
$$;
revoke execute on function public.lab_next_number(text) from public, anon;
grant execute on function public.lab_next_number(text) to authenticated;

-- ---------------------------------------------------------------------------
-- Test master
-- ---------------------------------------------------------------------------

-- One measured or reported value, e.g. Haemoglobin.
create table if not exists public.lab_parameters (
  id             uuid primary key default gen_random_uuid(),
  code           text not null unique check (code ~ '^[A-Z0-9_]{1,24}$'),
  name           text not null check (length(btrim(name)) > 0),
  print_name     text,
  department     text not null default 'General',
  result_type    text not null default 'numeric'
                 check (result_type in ('numeric', 'text', 'option', 'memo', 'calculated')),
  unit           text,
  decimals       smallint not null default 1 check (decimals between 0 and 4),
  options        text[] not null default '{}',     -- picklist values for 'option'
  default_value  text,
  formula        text,                             -- for 'calculated', e.g. {TCHOL} - {HDL} - {TG} / 5
  method         text,
  specimen       text,
  interpretation text,                             -- printed under the result
  is_active      boolean not null default true,
  sort_order     integer not null default 100,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint lab_param_formula_needed check (result_type <> 'calculated' or formula is not null)
);

-- Normal ranges by sex and age. Age is in days so newborn to adult all fit.
create table if not exists public.lab_reference_ranges (
  id             uuid primary key default gen_random_uuid(),
  parameter_id   uuid not null references public.lab_parameters (id) on delete cascade,
  sex            text not null default 'any' check (sex in ('any', 'male', 'female')),
  age_min_days   integer not null default 0 check (age_min_days >= 0),
  age_max_days   integer not null default 54750 check (age_max_days > 0),  -- 150 years
  low            numeric,
  high           numeric,
  critical_low   numeric,
  critical_high  numeric,
  display_text   text,           -- shown instead of low-high, e.g. "Desirable: below 200"
  normal_values  text[] not null default '{}',   -- for option/text results, e.g. {Negative}
  created_at     timestamptz not null default now(),
  constraint lab_range_ages check (age_max_days > age_min_days),
  constraint lab_range_order check (low is null or high is null or low <= high)
);
create index if not exists lab_ranges_param_idx on public.lab_reference_ranges (parameter_id);

-- A group printed together, e.g. Complete Blood Count.
create table if not exists public.lab_panels (
  id             uuid primary key default gen_random_uuid(),
  code           text not null unique check (code ~ '^[A-Z0-9_]{1,24}$'),
  name           text not null,
  department     text not null default 'General',
  interpretation text,
  new_page       boolean not null default false,
  is_active      boolean not null default true,
  sort_order     integer not null default 100,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create table if not exists public.lab_panel_parameters (
  panel_id     uuid not null references public.lab_panels (id) on delete cascade,
  parameter_id uuid not null references public.lab_parameters (id) on delete restrict,
  position     integer not null default 0,
  subheading   text,             -- e.g. "Differential count" printed above this row
  primary key (panel_id, parameter_id)
);

-- Price lists, e.g. Standard, a collection centre, a corporate panel.
create table if not exists public.lab_price_lists (
  id         uuid primary key default gen_random_uuid(),
  name       text not null unique,
  is_default boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index if not exists lab_price_lists_one_default on public.lab_price_lists (is_default) where is_default;

-- What the patient is billed for. Made of panels and/or single parameters.
create table if not exists public.lab_tests (
  id               uuid primary key default gen_random_uuid(),
  code             text not null unique check (code ~ '^[A-Z0-9_]{1,24}$'),
  name             text not null,
  category         text,
  sample_type      text,
  container        text,
  tat_hours        integer check (tat_hours is null or tat_hours > 0),
  price_inr        numeric(10, 2) not null default 0 check (price_inr >= 0),
  referral_pct     numeric(5, 2) check (referral_pct is null or referral_pct between 0 and 100),
  catalogue_slug   text,          -- link to the website catalogue
  is_active        boolean not null default true,
  sort_order       integer not null default 100,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create table if not exists public.lab_test_components (
  id           uuid primary key default gen_random_uuid(),
  test_id      uuid not null references public.lab_tests (id) on delete cascade,
  panel_id     uuid references public.lab_panels (id) on delete restrict,
  parameter_id uuid references public.lab_parameters (id) on delete restrict,
  position     integer not null default 0,
  constraint lab_component_one_kind check ((panel_id is null) <> (parameter_id is null))
);
create index if not exists lab_components_test_idx on public.lab_test_components (test_id);

create table if not exists public.lab_test_prices (
  test_id       uuid not null references public.lab_tests (id) on delete cascade,
  price_list_id uuid not null references public.lab_price_lists (id) on delete cascade,
  price_inr     numeric(10, 2) not null check (price_inr >= 0),
  primary key (test_id, price_list_id)
);

-- ---------------------------------------------------------------------------
-- People
-- ---------------------------------------------------------------------------
create table if not exists public.lab_doctors (
  id             uuid primary key default gen_random_uuid(),
  name           text not null,
  qualification  text,
  clinic         text,
  mobile         text,
  email          text,
  referral_pct   numeric(5, 2) check (referral_pct is null or referral_pct between 0 and 100),
  is_active      boolean not null default true,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create table if not exists public.lab_centres (
  id            uuid primary key default gen_random_uuid(),
  name          text not null unique,
  price_list_id uuid references public.lab_price_lists (id) on delete set null,
  is_active     boolean not null default true,
  created_at    timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Daily work
-- ---------------------------------------------------------------------------
create table if not exists public.lab_visits (
  id                   uuid primary key default gen_random_uuid(),
  lab_no               text not null unique,
  visit_date           date not null default (now() at time zone 'Asia/Kolkata')::date,
  patient_id           uuid references public.patients (id) on delete set null,
  patient_name         text not null check (length(btrim(patient_name)) > 1),
  age_years            smallint check (age_years between 0 and 130),
  age_months           smallint check (age_months between 0 and 11),
  age_days             smallint check (age_days between 0 and 31),
  sex                  text not null check (sex in ('male', 'female', 'other')),
  mobile               text,
  email                text,
  address              text,
  doctor_id            uuid references public.lab_doctors (id) on delete set null,
  doctor_name          text,       -- as printed, kept even if the doctor record changes
  centre_id            uuid references public.lab_centres (id) on delete set null,
  sample_source        text not null default 'lab' check (sample_source in ('lab', 'home', 'outside')),
  home_collection_id   uuid references public.home_collection_requests (id) on delete set null,
  priority             text not null default 'routine' check (priority in ('routine', 'urgent')),
  collected_at         timestamptz,
  clinical_notes       text,
  status               text not null default 'registered'
                       check (status in ('registered', 'collected', 'in_progress', 'ready', 'published', 'cancelled')),
  report_id            uuid references public.reports (id) on delete set null,
  published_at         timestamptz,
  created_by           uuid default auth.uid(),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint lab_visit_has_age check (age_years is not null or age_months is not null or age_days is not null)
);
create index if not exists lab_visits_date_idx on public.lab_visits (visit_date desc);
create index if not exists lab_visits_patient_idx on public.lab_visits (patient_id);
create index if not exists lab_visits_mobile_idx on public.lab_visits (mobile);

create table if not exists public.lab_visit_tests (
  id          uuid primary key default gen_random_uuid(),
  visit_id    uuid not null references public.lab_visits (id) on delete cascade,
  test_id     uuid not null references public.lab_tests (id) on delete restrict,
  test_name   text not null,
  price_inr   numeric(10, 2) not null default 0 check (price_inr >= 0),
  status      text not null default 'ordered' check (status in ('ordered', 'cancelled')),
  position    integer not null default 0,
  created_at  timestamptz not null default now()
);
create index if not exists lab_visit_tests_visit_idx on public.lab_visit_tests (visit_id);

create table if not exists public.lab_results (
  id             uuid primary key default gen_random_uuid(),
  visit_id       uuid not null references public.lab_visits (id) on delete cascade,
  visit_test_id  uuid not null references public.lab_visit_tests (id) on delete cascade,
  parameter_id   uuid not null references public.lab_parameters (id) on delete restrict,
  panel_id       uuid references public.lab_panels (id) on delete set null,
  position       integer not null default 0,
  value_text     text,
  value_num      numeric,
  unit           text,
  ref_low        numeric,
  ref_high       numeric,
  ref_text       text,
  flag           text check (flag is null or flag in ('L', 'H', 'LL', 'HH', 'A')),
  comment        text,
  status         text not null default 'pending' check (status in ('pending', 'entered', 'verified')),
  entered_by     uuid,
  entered_at     timestamptz,
  verified_by    uuid,
  verified_at    timestamptz,
  updated_at     timestamptz not null default now(),
  unique (visit_test_id, parameter_id)
);
create index if not exists lab_results_visit_idx on public.lab_results (visit_id);

create table if not exists public.lab_result_history (
  id          bigint generated always as identity primary key,
  result_id   uuid not null references public.lab_results (id) on delete cascade,
  old_value   text,
  new_value   text,
  old_status  text,
  new_status  text,
  changed_by  uuid default auth.uid(),
  changed_at  timestamptz not null default now()
);
create index if not exists lab_result_history_result_idx on public.lab_result_history (result_id);

-- Results: stamp who entered and verified, keep history, and let only
-- pathologists verify or change a verified result.
create or replace function public.lab_results_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if old.status = 'verified' and (
         new.value_text is distinct from old.value_text
      or new.value_num  is distinct from old.value_num
      or new.status     is distinct from old.status) then
      if not public.lab_is_pathologist() then
        raise exception 'Only a pathologist can change a verified result' using errcode = '42501';
      end if;
    end if;
    if new.status = 'verified' and old.status is distinct from 'verified' then
      if not public.lab_is_pathologist() then
        raise exception 'Only a pathologist can verify results' using errcode = '42501';
      end if;
      new.verified_by := auth.uid();
      new.verified_at := now();
    end if;
    if new.status <> 'verified' then
      new.verified_by := null;
      new.verified_at := null;
    end if;
    if new.value_text is distinct from old.value_text or new.value_num is distinct from old.value_num then
      new.entered_by := auth.uid();
      new.entered_at := now();
      insert into public.lab_result_history (result_id, old_value, new_value, old_status, new_status)
      values (old.id, coalesce(old.value_text, old.value_num::text), coalesce(new.value_text, new.value_num::text), old.status, new.status);
    elsif new.status is distinct from old.status then
      insert into public.lab_result_history (result_id, old_value, new_value, old_status, new_status)
      values (old.id, coalesce(old.value_text, old.value_num::text), coalesce(new.value_text, new.value_num::text), old.status, new.status);
    end if;
  elsif tg_op = 'INSERT' then
    if new.status = 'verified' then
      raise exception 'Results are verified after they are entered' using errcode = '42501';
    end if;
    if new.value_text is not null or new.value_num is not null then
      new.entered_by := auth.uid();
      new.entered_at := now();
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists lab_results_guard on public.lab_results;
create trigger lab_results_guard before insert or update on public.lab_results
  for each row execute function public.lab_results_guard();

-- Verified results cannot be deleted by anyone through the API.
create or replace function public.lab_results_no_delete_verified()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.status = 'verified' then
    raise exception 'A verified result cannot be deleted' using errcode = '42501';
  end if;
  return old;
end;
$$;
drop trigger if exists lab_results_no_delete_verified on public.lab_results;
create trigger lab_results_no_delete_verified before delete on public.lab_results
  for each row execute function public.lab_results_no_delete_verified();

-- ---------------------------------------------------------------------------
-- Money
-- ---------------------------------------------------------------------------
create table if not exists public.lab_invoices (
  id            uuid primary key default gen_random_uuid(),
  visit_id      uuid not null unique references public.lab_visits (id) on delete cascade,
  bill_no       text not null unique,
  price_list_id uuid references public.lab_price_lists (id) on delete set null,
  subtotal_inr  numeric(10, 2) not null default 0 check (subtotal_inr >= 0),
  discount_inr  numeric(10, 2) not null default 0 check (discount_inr >= 0),
  discount_note text,
  total_inr     numeric(10, 2) generated always as (greatest(subtotal_inr - discount_inr, 0)) stored,
  bill_to       text not null default 'patient' check (bill_to in ('patient', 'account')),
  account_name  text,            -- company or panel when billed on account
  created_by    uuid default auth.uid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint lab_invoice_discount check (discount_inr <= subtotal_inr),
  constraint lab_invoice_account check (bill_to = 'patient' or account_name is not null)
);

create table if not exists public.lab_payments (
  id           uuid primary key default gen_random_uuid(),
  invoice_id   uuid not null references public.lab_invoices (id) on delete restrict,
  amount_inr   numeric(10, 2) not null check (amount_inr <> 0),  -- negative = refund
  mode         text not null check (mode in ('cash', 'upi', 'card', 'cheque', 'bank', 'other')),
  reference    text,
  received_by  uuid default auth.uid(),
  received_at  timestamptz not null default now()
);
create index if not exists lab_payments_invoice_idx on public.lab_payments (invoice_id);
create index if not exists lab_payments_received_idx on public.lab_payments (received_at);

-- Payments are a ledger: correct with a refund row, never by editing.
create or replace function public.lab_payments_append_only()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'Payments cannot be changed or deleted. Add a refund instead.' using errcode = '42501';
end;
$$;
drop trigger if exists lab_payments_append_only on public.lab_payments;
create trigger lab_payments_append_only before update or delete on public.lab_payments
  for each row execute function public.lab_payments_append_only();

-- Bill balance at a glance.
create or replace view public.lab_invoice_balances
with (security_invoker = true) as
select i.id as invoice_id,
       i.visit_id,
       i.bill_no,
       i.total_inr,
       coalesce(sum(p.amount_inr), 0)::numeric(10, 2) as paid_inr,
       (i.total_inr - coalesce(sum(p.amount_inr), 0))::numeric(10, 2) as balance_inr
from public.lab_invoices i
left join public.lab_payments p on p.invoice_id = i.id
group by i.id;

-- ---------------------------------------------------------------------------
-- updated_at triggers
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['lab_parameters', 'lab_panels', 'lab_tests', 'lab_doctors', 'lab_visits', 'lab_invoices'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_touch', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.nova_touch_updated_at()', t || '_touch', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Row security: staff only, everywhere
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'lab_parameters', 'lab_reference_ranges', 'lab_panels', 'lab_panel_parameters',
    'lab_price_lists', 'lab_tests', 'lab_test_components', 'lab_test_prices',
    'lab_doctors', 'lab_centres', 'lab_visits', 'lab_visit_tests', 'lab_results',
    'lab_invoices', 'lab_payments'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', 'staff only', t);
    execute format(
      'create policy %I on public.%I for all to authenticated using (public.is_staff_or_admin()) with check (public.is_staff_or_admin())',
      'staff only', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end;
$$;

alter table public.lab_result_history enable row level security;
drop policy if exists "staff read history" on public.lab_result_history;
create policy "staff read history" on public.lab_result_history
  for select to authenticated using (public.is_staff_or_admin());
revoke all on public.lab_result_history from anon;
grant select on public.lab_result_history to authenticated;

revoke all on public.lab_invoice_balances from anon;
grant select on public.lab_invoice_balances to authenticated;

-- ---------------------------------------------------------------------------
-- Registration in one step: visit, ordered tests, empty result rows for every
-- parameter, the bill and an optional first payment. Either all of it is
-- saved or none of it. Runs with the caller's rights, so staff-only rules apply.
-- ---------------------------------------------------------------------------
create or replace function public.lab_register_visit(p jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_visit   uuid;
  v_lab_no  text;
  v_bill_no text;
  v_invoice uuid;
  v_patient uuid := nullif(p->>'patient_id', '')::uuid;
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

  -- Link to the patient register: same mobile and same name, else a new record.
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

  v_lab_no := public.lab_next_number('lab');
  insert into public.lab_visits (
    lab_no, patient_id, patient_name, age_years, age_months, age_days, sex, mobile, email, address,
    doctor_id, doctor_name, centre_id, sample_source, home_collection_id, priority, clinical_notes,
    collected_at, status)
  values (
    v_lab_no, v_patient, v_name,
    nullif(p->>'age_years', '')::smallint, nullif(p->>'age_months', '')::smallint, nullif(p->>'age_days', '')::smallint,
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
$$;
revoke execute on function public.lab_register_visit(jsonb) from public, anon;
grant execute on function public.lab_register_visit(jsonb) to authenticated;

insert into public.lab_price_lists (name, is_default)
select 'Standard', true
where not exists (select 1 from public.lab_price_lists where is_default);

commit;
