-- Only admins can permanently delete patients, reports and website requests.
--
-- The staff workspace already shows the delete buttons to admins only; this
-- makes the database enforce it, so a staff account can't delete through the
-- API either. "Admin" here is an active staff_users row with role 'admin'
-- (the same check used for pathologist sign-off). Deletes made without a
-- signed-in user (the database owner, migrations, maintenance scripts) are
-- not affected. Additive: one function and five triggers; no data changes.

create or replace function public.require_admin_to_delete()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and not exists (
    select 1 from public.staff_users s
    where s.user_id = auth.uid() and s.role = 'admin' and coalesce(s.active, true)
  ) then
    raise exception 'Only an admin can delete this' using errcode = '42501';
  end if;
  return old;
end;
$$;
revoke execute on function public.require_admin_to_delete() from public, anon;

do $$
declare
  t text;
begin
  foreach t in array array['patients', 'reports', 'home_collection_requests', 'prescription_requests', 'contact_enquiries'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists %I on public.%I', t || '_admin_delete', t);
      execute format('create trigger %I before delete on public.%I for each row execute function public.require_admin_to_delete()', t || '_admin_delete', t);
    end if;
  end loop;
end $$;
