-- Save one referring doctor's whole list of test cuts in one step.
--
-- lab_set_doctor_test_rates(p_doctor, p_rates) makes the doctor's rows in
-- lab_doctor_test_rates exactly p_rates: rows not in the list are removed,
-- the rest added or changed, all or nothing, so a failed save leaves the
-- doctor's cuts exactly as they were. Saves for the same doctor run one at a
-- time (the doctor's row is locked), so two saves at once can't leave a mix
-- of both lists. Runs as the caller (security invoker), so the "staff only"
-- policies on lab_doctors and lab_doctor_test_rates still decide who may
-- change cuts.
--
-- p_rates: [{"test_id": "<uuid>", "cut_pct": 30}, ...]
--
-- Apply after 20261205120000_doctor_test_rates.sql. Adds one function, no
-- table or data changes. Safe to run again. Until it is applied, the app
-- saves the list row by row as before.

create or replace function public.lab_set_doctor_test_rates(p_doctor uuid, p_rates jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if not public.is_staff_or_admin() then
    raise exception 'Only staff can change a doctor''s cuts' using errcode = '42501';
  end if;
  -- One save per doctor at a time: a second save waits here until the first
  -- commits, then replaces its rows instead of mixing the two lists.
  perform 1 from public.lab_doctors where id = p_doctor for update;
  if not found then
    raise exception 'This doctor was not found. They may have been removed.' using errcode = 'P0002';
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
