-- Admins can permanently delete a lab order (for example a test or mistaken
-- registration).
--
-- public.lab_delete_visit(visit_id) removes, in one transaction:
--   the order, its tests and results (with their edit history), its bill and
--   payments, its critical-call log entries, and every report published from
--   it (the report rows; the PDFs are removed by the app afterwards using the
--   file paths this function returns).
--
-- Only an active staff_users row with role 'admin' may call it. The
-- protections that stop verified results and payments from being deleted
-- stay in force everywhere else: they now allow a delete only while this
-- function is deleting that same order (a transaction-local setting that
-- API clients cannot set). Additive: one function, two trigger functions
-- replaced with the same behaviour plus that one exception. No data changes.

begin;

create or replace function public.lab_results_no_delete_verified()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.status = 'verified'
     and coalesce(current_setting('nova.deleting_visit', true), '') <> old.visit_id::text then
    raise exception 'A verified result cannot be deleted' using errcode = '42501';
  end if;
  return old;
end;
$$;

create or replace function public.lab_payments_append_only()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' and exists (
    select 1 from public.lab_invoices i
    where i.id = old.invoice_id
      and i.visit_id::text = coalesce(current_setting('nova.deleting_visit', true), '')
  ) then
    return old;
  end if;
  raise exception 'Payments cannot be changed or deleted. Add a refund instead.' using errcode = '42501';
end;
$$;

create or replace function public.lab_delete_visit(p_visit uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_lab_no text;
  v_report uuid;
  v_paths  text[];
begin
  if auth.uid() is null or not exists (
    select 1 from public.staff_users s
    where s.user_id = auth.uid() and s.role = 'admin' and coalesce(s.active, true)
  ) then
    raise exception 'Only an admin can delete an order' using errcode = '42501';
  end if;

  select lab_no, report_id into v_lab_no, v_report
  from public.lab_visits where id = p_visit for update;
  if v_lab_no is null then
    raise exception 'This order was not found. It may already be deleted.' using errcode = 'P0002';
  end if;

  perform set_config('nova.deleting_visit', p_visit::text, true);

  -- Reports published from this order: the linked one, and earlier versions
  -- (each publish stores its PDF as <report number>/<lab no>.pdf).
  select coalesce(array_agg(r.file_path) filter (where r.file_path is not null), '{}')
    into v_paths
  from public.reports r
  where r.id = v_report or r.file_path like '%/' || v_lab_no || '.pdf';

  update public.lab_visits set report_id = null where id = p_visit;
  delete from public.reports r
  where r.id = v_report or r.file_path like '%/' || v_lab_no || '.pdf';

  delete from public.lab_critical_calls where visit_id = p_visit;
  delete from public.lab_payments p
  using public.lab_invoices i
  where p.invoice_id = i.id and i.visit_id = p_visit;
  -- Cascades to tests, results, result history and the bill.
  delete from public.lab_visits where id = p_visit;

  perform set_config('nova.deleting_visit', '', true);
  return jsonb_build_object('lab_no', v_lab_no, 'file_paths', to_jsonb(v_paths));
end;
$$;

revoke execute on function public.lab_delete_visit(uuid) from public, anon;
grant execute on function public.lab_delete_visit(uuid) to authenticated;

commit;
