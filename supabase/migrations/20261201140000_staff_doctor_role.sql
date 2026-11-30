-- A third staff role: 'doctor', between 'staff' and 'admin'.
--
-- What each role sees in the staff workspace (enforced by the app):
--   staff   Workspace, Reports and Orders
--   doctor  the same, plus Operations (analytics, inventory, day book)
--   admin   everything (users, deletes, doctor statements, catalogue)
-- Admin-only database rules (deletes, sign-off, users, doctor payouts) still
-- check role = 'admin', so a doctor gets no extra database rights.
--
-- Allows 'doctor' in staff_users.role whether the column is text with a
-- check constraint or an enum, and lets staff_update_user() set it.
-- No data changes.

-- 1. Allow the value.
do $$
declare
  v_type text;
  v_enum boolean;
  c record;
begin
  select t.typname, t.typtype = 'e'
    into v_type, v_enum
  from pg_attribute a
  join pg_type t on t.oid = a.atttypid
  where a.attrelid = 'public.staff_users'::regclass and a.attname = 'role';

  if v_enum then
    execute format('alter type public.%I add value if not exists %L', v_type, 'doctor');
  else
    for c in
      select conname from pg_constraint
      where conrelid = 'public.staff_users'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%role%'
    loop
      execute format('alter table public.staff_users drop constraint %I', c.conname);
    end loop;
    alter table public.staff_users add constraint staff_users_role_check check (role in ('staff', 'doctor', 'admin'));
  end if;
end $$;

-- 2. Let admins choose it on the Users screen.
create or replace function public.staff_update_user(p_staff_id uuid, p_role text, p_active boolean, p_full_name text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_target public.staff_users%rowtype;
  v_other_admins integer;
begin
  if not public.lab_is_pathologist() then
    raise exception 'Only an admin can change users' using errcode = '42501';
  end if;
  if p_role not in ('staff', 'doctor', 'admin') then
    raise exception 'Unknown role' using errcode = '22023';
  end if;

  select * into v_target from public.staff_users where id = p_staff_id for update;
  if not found then
    raise exception 'This user was not found' using errcode = 'P0002';
  end if;

  if v_target.user_id = auth.uid() and (p_role <> 'admin' or not p_active) then
    raise exception 'You can''t remove your own admin access. Ask another admin.' using errcode = '42501';
  end if;

  if v_target.role::text = 'admin' and coalesce(v_target.active, true) and (p_role <> 'admin' or not p_active) then
    select count(*) into v_other_admins
    from public.staff_users
    where role::text = 'admin' and coalesce(active, true) and id <> p_staff_id;
    if v_other_admins = 0 then
      raise exception 'At least one admin must keep access' using errcode = '42501';
    end if;
  end if;

  -- The role is written as a literal so this works whether the column is text or an enum.
  execute format(
    'update public.staff_users set role = %L, active = $1, full_name = $2 where id = $3',
    p_role
  ) using p_active, nullif(btrim(coalesce(p_full_name, '')), ''), p_staff_id;
end;
$$;
revoke execute on function public.staff_update_user(uuid, text, boolean, text) from public, anon;
grant execute on function public.staff_update_user(uuid, text, boolean, text) to authenticated;
