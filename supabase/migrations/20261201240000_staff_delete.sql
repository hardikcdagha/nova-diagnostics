-- Every staff role can permanently delete records.
--
-- The owner decided staff (and doctors) get full rights except the Users
-- and Activity pages. Permanent deletes were admin-only in three places;
-- each now allows any active staff_users row (staff, doctor or admin):
--   1. require_admin_to_delete(): the delete check on patients, reports and
--      website requests (home collections, prescriptions, enquiries). Same
--      name, so the existing triggers keep using it.
--   2. lab_delete_visit(): deleting a lab order. Same body as
--      20261201100000_admin_delete_order.sql apart from the staff check.
--   3. Report PDFs in the private "reports" storage bucket: staff may remove
--      them (the app removes a deleted report's PDF). Additive policy.
-- Deletes without a signed-in user (owner, migrations) are unaffected, and
-- verified results and payments still can't be deleted except as part of
-- deleting their whole order. Managing staff users stays admin-only.
-- No data changes.

begin;

create or replace function public.require_admin_to_delete()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and not exists (
    select 1 from public.staff_users s
    where s.user_id = auth.uid() and coalesce(s.active, true)
  ) then
    raise exception 'Only staff can delete this' using errcode = '42501';
  end if;
  return old;
end;
$$;
revoke execute on function public.require_admin_to_delete() from public, anon;

create or replace function public.lab_delete_visit(p_visit uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_lab_no text;
  v_report uuid;
  v_paths  text[];
begin
  if auth.uid() is null or not exists (
    select 1 from public.staff_users s
    where s.user_id = auth.uid() and coalesce(s.active, true)
  ) then
    raise exception 'Only staff can delete an order' using errcode = '42501';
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

drop policy if exists "staff delete report files" on storage.objects;
create policy "staff delete report files" on storage.objects
  for delete to authenticated
  using (bucket_id = 'reports' and public.is_staff_or_admin());

commit;
