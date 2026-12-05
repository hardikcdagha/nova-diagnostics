-- A referring doctor's own cut on particular tests.
--
-- Example: Dr Girish's usual cut is 20% (lab_doctors.referral_pct), but he
-- takes 30% on CBC and 50% on HCV. Each row here is one such test for one
-- doctor. The patient's price never changes; only the doctor's cut does.
--
-- The cut on a test is worked out in this order:
--   1. this table (the doctor's own % for that test),
--   2. the test's own Referral % (lab_tests.referral_pct, e.g. Dengue NS1),
--   3. the doctor's usual % (lab_doctors.referral_pct).
-- Doctors with no rows here work out exactly as before.
--
-- Orders keep the cut saved on them (lab_visits.referral_fee_inr), so a new
-- rate only affects new orders. Same access as lab_doctors: every active
-- staff member (staff, doctor, admin) may read and edit; the public and
-- patients can't. Additive: one new table, no data changes.

create table if not exists public.lab_doctor_test_rates (
  id          uuid primary key default gen_random_uuid(),
  doctor_id   uuid not null references public.lab_doctors (id) on delete cascade,
  test_id     uuid not null references public.lab_tests (id) on delete cascade,
  cut_pct     numeric(5, 2) not null check (cut_pct >= 0 and cut_pct <= 100),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (doctor_id, test_id)
);
create index if not exists lab_doctor_test_rates_test_idx on public.lab_doctor_test_rates (test_id);

drop trigger if exists lab_doctor_test_rates_touch on public.lab_doctor_test_rates;
create trigger lab_doctor_test_rates_touch before update on public.lab_doctor_test_rates
  for each row execute function public.nova_touch_updated_at();

alter table public.lab_doctor_test_rates enable row level security;
drop policy if exists "staff only" on public.lab_doctor_test_rates;
create policy "staff only" on public.lab_doctor_test_rates
  for all to authenticated
  using (public.is_staff_or_admin())
  with check (public.is_staff_or_admin());
revoke all on public.lab_doctor_test_rates from anon;
grant select, insert, update, delete on public.lab_doctor_test_rates to authenticated;

-- Save one doctor's whole list in one step: rows not in p_rates are removed,
-- the rest added or changed, all or nothing, so a failed save leaves the
-- doctor's cuts exactly as they were. Runs as the caller, so the "staff
-- only" policy above still decides who may change cuts.
-- p_rates: [{"test_id": "<uuid>", "cut_pct": 30}, ...]
create or replace function public.lab_set_doctor_test_rates(p_doctor uuid, p_rates jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if not public.is_staff_or_admin() then
    raise exception 'Only staff can change a doctor''s cuts' using errcode = '42501';
  end if;
  delete from public.lab_doctor_test_rates r
  where r.doctor_id = p_doctor
    and not exists (
      select 1 from jsonb_array_elements(coalesce(p_rates, '[]'::jsonb)) x
      where (x->>'test_id')::uuid = r.test_id
    );
  insert into public.lab_doctor_test_rates (doctor_id, test_id, cut_pct)
  select p_doctor, (x->>'test_id')::uuid, (x->>'cut_pct')::numeric
  from jsonb_array_elements(coalesce(p_rates, '[]'::jsonb)) x
  on conflict (doctor_id, test_id) do update
    set cut_pct = excluded.cut_pct
    where public.lab_doctor_test_rates.cut_pct is distinct from excluded.cut_pct;
end;
$$;
revoke execute on function public.lab_set_doctor_test_rates(uuid, jsonb) from public, anon;
grant execute on function public.lab_set_doctor_test_rates(uuid, jsonb) to authenticated;
