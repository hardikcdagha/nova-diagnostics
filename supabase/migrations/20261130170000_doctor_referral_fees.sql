-- Referral fees for referring doctors.
--
-- Each order keeps the referring doctor's fee worked out when it was made
-- (from the doctor's referral %, after any patient discount, or typed by an
-- admin), so changing a doctor's rate later never changes past months.
-- Payments to doctors, part or full, at any time, go in lab_doctor_payouts;
-- the month-end balance is fees earned minus payments made. Admins only.
-- Additive: one nullable column and one new table.

alter table public.lab_visits
  add column if not exists referral_fee_inr numeric(10, 2)
  check (referral_fee_inr is null or referral_fee_inr >= 0);

create table if not exists public.lab_doctor_payouts (
  id          uuid primary key default gen_random_uuid(),
  doctor_id   uuid not null references public.lab_doctors (id) on delete restrict,
  amount_inr  numeric(10, 2) not null check (amount_inr > 0),
  paid_on     date not null default (now() at time zone 'Asia/Kolkata')::date,
  mode        text not null default 'cash' check (mode in ('cash', 'upi', 'bank', 'cheque', 'other')),
  reference   text,
  note        text,
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now()
);
create index if not exists lab_doctor_payouts_doctor_idx on public.lab_doctor_payouts (doctor_id, paid_on);

alter table public.lab_doctor_payouts enable row level security;
drop policy if exists "admins manage doctor payouts" on public.lab_doctor_payouts;
create policy "admins manage doctor payouts" on public.lab_doctor_payouts
  for all to authenticated
  using (public.lab_is_pathologist())
  with check (public.lab_is_pathologist());
revoke all on public.lab_doctor_payouts from anon;
grant select, insert, update, delete on public.lab_doctor_payouts to authenticated;
