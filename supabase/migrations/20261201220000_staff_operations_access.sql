-- Staff can open Operations (Analytics, Inventory, Doctor statements,
-- Finance: day book).
--
-- Orders, bills, payments and inventory were already readable by every
-- active staff member. Payments made to referring doctors
-- (lab_doctor_payouts) were readable by doctors and admins only, so staff
-- would see every doctor's balance as unpaid. Every active staff member may
-- now read them; only admins may still record, change or remove a payment.
-- No data changes. Run after 20261201200000_doctor_statements_access.sql.

drop policy if exists "admins manage doctor payouts" on public.lab_doctor_payouts;
drop policy if exists "doctors and admins read doctor payouts" on public.lab_doctor_payouts;
drop policy if exists "staff read doctor payouts" on public.lab_doctor_payouts;
drop policy if exists "admins add doctor payouts" on public.lab_doctor_payouts;
drop policy if exists "admins change doctor payouts" on public.lab_doctor_payouts;
drop policy if exists "admins remove doctor payouts" on public.lab_doctor_payouts;

create policy "staff read doctor payouts" on public.lab_doctor_payouts
  for select to authenticated using (public.is_staff_or_admin());
create policy "admins add doctor payouts" on public.lab_doctor_payouts
  for insert to authenticated with check (public.lab_is_pathologist());
create policy "admins change doctor payouts" on public.lab_doctor_payouts
  for update to authenticated using (public.lab_is_pathologist()) with check (public.lab_is_pathologist());
create policy "admins remove doctor payouts" on public.lab_doctor_payouts
  for delete to authenticated using (public.lab_is_pathologist());
