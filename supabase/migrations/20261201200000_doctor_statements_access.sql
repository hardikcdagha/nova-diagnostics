-- Doctors can see Doctor statements.
--
-- Payments made to referring doctors (lab_doctor_payouts) were readable by
-- admins only, so a staff account with the 'doctor' role saw every balance
-- as unpaid. Doctors may now read them; only admins may still record,
-- change or remove a payment. No data changes.

create or replace function public.lab_is_doctor_or_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.staff_users s
    where s.user_id = auth.uid() and s.role::text in ('doctor', 'admin') and coalesce(s.active, true)
  );
$$;
revoke execute on function public.lab_is_doctor_or_admin() from public, anon;
grant execute on function public.lab_is_doctor_or_admin() to authenticated;

drop policy if exists "admins manage doctor payouts" on public.lab_doctor_payouts;
drop policy if exists "doctors and admins read doctor payouts" on public.lab_doctor_payouts;
drop policy if exists "admins add doctor payouts" on public.lab_doctor_payouts;
drop policy if exists "admins change doctor payouts" on public.lab_doctor_payouts;
drop policy if exists "admins remove doctor payouts" on public.lab_doctor_payouts;

create policy "doctors and admins read doctor payouts" on public.lab_doctor_payouts
  for select to authenticated using (public.lab_is_doctor_or_admin());
create policy "admins add doctor payouts" on public.lab_doctor_payouts
  for insert to authenticated with check (public.lab_is_pathologist());
create policy "admins change doctor payouts" on public.lab_doctor_payouts
  for update to authenticated using (public.lab_is_pathologist()) with check (public.lab_is_pathologist());
create policy "admins remove doctor payouts" on public.lab_doctor_payouts
  for delete to authenticated using (public.lab_is_pathologist());
