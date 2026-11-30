-- Every staff role records payments to referring doctors.
--
-- The owner decided staff (and doctors) get full editing rights, prices and
-- doctors' cuts included, except the Users and Activity pages. Prices, the
-- test catalogue and referring doctors were already editable by every
-- active staff member. Payments to doctors (lab_doctor_payouts) were
-- admin-only to add, change or remove; now any active staff member can.
-- Permanent deletes of patients, reports, orders and requests stay
-- admin-only, as does managing staff users. No data changes.
-- Run after 20261201220000_staff_operations_access.sql.

drop policy if exists "admins manage doctor payouts" on public.lab_doctor_payouts;
drop policy if exists "doctors and admins read doctor payouts" on public.lab_doctor_payouts;
drop policy if exists "staff read doctor payouts" on public.lab_doctor_payouts;
drop policy if exists "admins add doctor payouts" on public.lab_doctor_payouts;
drop policy if exists "admins change doctor payouts" on public.lab_doctor_payouts;
drop policy if exists "admins remove doctor payouts" on public.lab_doctor_payouts;
drop policy if exists "staff manage doctor payouts" on public.lab_doctor_payouts;

create policy "staff manage doctor payouts" on public.lab_doctor_payouts
  for all to authenticated using (public.is_staff_or_admin()) with check (public.is_staff_or_admin());
