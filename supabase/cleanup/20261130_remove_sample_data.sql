-- One-off cleanup: remove the sample (test) data from the live database.
--
-- Run once, as the database owner (Supabase SQL editor), after reviewing the
-- preview counts it prints. Everything happens in one transaction: if any
-- step fails, nothing is removed.
--
-- What it removes, permanently:
--   * every Nova Lab order whose clinical notes start with
--     "Sample record for testing" (the 71 sample orders for 61 made-up
--     patients added on 29-30 Nov 2026), and every order for a patient named
--     "DEMO ..." (the earlier DEMO test orders), together with their tests,
--     results, result history, critical-call log entries, bills and payments;
--   * the 8 made-up referring doctors.
-- What it keeps:
--   * Dr Girish Moharir and Dr Sujit Singh (real referring doctors); only the
--     made-up qualification and clinic text on them is cleared;
--   * test prices, the test catalogue and every other order.
--
-- Payments and verified results are normally protected from deletion. Those
-- two guards are switched off only inside this transaction, for these rows,
-- and switched back on before it commits.

begin;

create temp table _sample_visits on commit drop as
  select id from public.lab_visits
  where clinical_notes like 'Sample record for testing%'
     or patient_name ilike 'DEMO %';

-- Preview: check these numbers before letting it commit.
select
  (select count(*) from _sample_visits) as orders_to_remove,
  (select count(distinct patient_name) from public.lab_visits where id in (select id from _sample_visits)) as patients,
  (select count(*) from public.lab_payments p join public.lab_invoices i on i.id = p.invoice_id
     where i.visit_id in (select id from _sample_visits)) as payments_to_remove;

-- Critical-call log (the table exists once the QC migration is applied).
do $$
begin
  if to_regclass('public.lab_critical_calls') is not null then
    execute 'delete from public.lab_critical_calls where visit_id in (select id from _sample_visits)';
  end if;
end $$;

alter table public.lab_payments disable trigger lab_payments_append_only;
alter table public.lab_results disable trigger lab_results_no_delete_verified;

delete from public.lab_payments
  where invoice_id in (select id from public.lab_invoices where visit_id in (select id from _sample_visits));
-- Tests, results, result history and the bill go with the order (on delete cascade).
delete from public.lab_visits where id in (select id from _sample_visits);

alter table public.lab_payments enable trigger lab_payments_append_only;
alter table public.lab_results enable trigger lab_results_no_delete_verified;

-- Referring doctors: drop the 8 made-up ones (only if no remaining order uses them).
delete from public.lab_doctors d
  where d.name in ('Dr Anjali Deshmukh', 'Dr Rakesh Mehta', 'Dr Sneha Kulkarni', 'Dr Imran Shaikh',
                   'Dr Prakash Iyer', 'Dr Vivek Patil', 'Dr Farah Khan', 'Dr Nitin Joshi')
    and not exists (select 1 from public.lab_visits v where v.doctor_id = d.id);
update public.lab_doctors set qualification = null, clinic = null
  where name in ('Dr Girish Moharir', 'Dr Sujit Singh');

-- After: both counts should be 0.
select
  (select count(*) from public.lab_visits where clinical_notes like 'Sample record for testing%' or patient_name ilike 'DEMO %') as sample_orders_left,
  (select count(*) from public.lab_doctors where name in ('Dr Anjali Deshmukh', 'Dr Rakesh Mehta', 'Dr Sneha Kulkarni', 'Dr Imran Shaikh',
                   'Dr Prakash Iyer', 'Dr Vivek Patil', 'Dr Farah Khan', 'Dr Nitin Joshi')) as sample_doctors_left;

commit;
