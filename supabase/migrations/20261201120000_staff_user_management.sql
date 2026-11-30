-- Users: admins manage who can sign in to the staff workspace.
--
-- staff_users gains a display name, the email it was invited with, and who
-- invited them and when. Two admin-only functions back the Users screen:
--   staff_list_users()   everyone with staff access, with sign-in status
--                        (invite pending until they have set a password)
--   staff_update_user()  change a person's role, name, or remove / restore
--                        their access
-- Safeguards: an admin can't remove their own access or admin role, and the
-- last active admin can't be removed or demoted, so nobody gets locked out.
-- Invitations and password-reset links are sent by the manage-staff Edge
-- Function (it needs the service role to create sign-in links).
-- Additive: four nullable columns and two functions. No data changes.

begin;

alter table public.staff_users add column if not exists full_name text;
alter table public.staff_users add column if not exists email text;
alter table public.staff_users add column if not exists invited_by uuid;
alter table public.staff_users add column if not exists invited_at timestamptz;

create or replace function public.staff_list_users()
returns table (
  id uuid,
  user_id uuid,
  email text,
  full_name text,
  role text,
  active boolean,
  invited_at timestamptz,
  created_at timestamptz,
  last_sign_in_at timestamptz,
  password_set boolean
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.lab_is_pathologist() then
    raise exception 'Only an admin can see users' using errcode = '42501';
  end if;
  return query
  select s.id,
         s.user_id,
         coalesce(u.email, s.email)::text,
         coalesce(nullif(btrim(s.full_name), ''), nullif(btrim(u.raw_user_meta_data ->> 'full_name'), ''))::text,
         s.role::text,
         coalesce(s.active, true),
         s.invited_at,
         s.created_at,
         u.last_sign_in_at,
         coalesce(u.encrypted_password, '') <> ''
  from public.staff_users s
  left join auth.users u on u.id = s.user_id
  order by coalesce(s.active, true) desc, s.created_at;
end;
$$;
revoke execute on function public.staff_list_users() from public, anon;
grant execute on function public.staff_list_users() to authenticated;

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
  if p_role not in ('staff', 'admin') then
    raise exception 'Unknown role' using errcode = '22023';
  end if;

  select * into v_target from public.staff_users where id = p_staff_id for update;
  if not found then
    raise exception 'This user was not found' using errcode = 'P0002';
  end if;

  if v_target.user_id = auth.uid() and (p_role <> 'admin' or not p_active) then
    raise exception 'You can''t remove your own admin access. Ask another admin.' using errcode = '42501';
  end if;

  if v_target.role = 'admin' and coalesce(v_target.active, true) and (p_role <> 'admin' or not p_active) then
    select count(*) into v_other_admins
    from public.staff_users
    where role = 'admin' and coalesce(active, true) and id <> p_staff_id;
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

commit;
