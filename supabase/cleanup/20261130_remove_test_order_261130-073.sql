-- One-off cleanup: remove test order 261130-073 (Hardik Dagha, CBC + ESR,
-- Rs 400, released at about 1:39 am IST on 30 Nov 2026). It was made while
-- testing and was not marked as sample data, so the earlier cleanup kept it.
--
-- Run once as the database owner. One transaction: if any step fails,
-- nothing is removed. Removes the order with its tests, results, history,
-- bill and payment, and its released report record NOVA-2026-G6KJN6 (so the
-- report link and the patient-account entry stop working).
--
-- Also delete the PDF from Storage (SQL can't remove Storage files):
--   bucket "reports", file "NOVA-2026-G6KJN6/261130-073.pdf"
--   e.g. Supabase dashboard > Storage > reports, or
--   supabase storage rm --experimental ss:///reports/NOVA-2026-G6KJN6/261130-073.pdf

begin;

create temp table _test_visit on commit drop as
  select id, report_id from public.lab_visits where lab_no = '261130-073' and patient_name = 'Hardik Dagha';

-- Preview: expect 1 order and 1 report.
select (select count(*) from _test_visit) as orders_to_remove,
       (select count(*) from public.reports where id in (select report_id from _test_visit)) as reports_to_remove;

do $$
begin
  if (select count(*) from _test_visit) <> 1 then
    raise exception 'Expected exactly one order 261130-073 for Hardik Dagha; found %', (select count(*) from _test_visit);
  end if;
  if to_regclass('public.lab_critical_calls') is not null then
    execute 'delete from public.lab_critical_calls where visit_id in (select id from _test_visit)';
  end if;
end $$;

alter table public.lab_payments disable trigger lab_payments_append_only;
alter table public.lab_results disable trigger lab_results_no_delete_verified;

delete from public.lab_payments
  where invoice_id in (select id from public.lab_invoices where visit_id in (select id from _test_visit));
delete from public.lab_visits where id in (select id from _test_visit);

alter table public.lab_payments enable trigger lab_payments_append_only;
alter table public.lab_results enable trigger lab_results_no_delete_verified;

delete from public.reports where id in (select report_id from _test_visit where report_id is not null);

-- After: both should be 0.
select (select count(*) from public.lab_visits where lab_no = '261130-073') as order_left,
       (select count(*) from public.reports where report_number = 'NOVA-2026-G6KJN6') as report_left;

commit;
