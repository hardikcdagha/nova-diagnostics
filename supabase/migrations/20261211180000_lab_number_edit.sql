-- Staff can correct an order's lab number (the number at the top of the order).
--
-- lab_change_lab_no(order, new number) holds the rules:
--   * same letters and the same number of digits (NV-00030 -> NV-00031)
--   * at most 10 away from the order's own number, and at most 10 past the
--     newest number given out
--   * never a number another order or a released report already has
--   * not once the order's own report is released: the patient's copy and its
--     stored PDF carry the number
-- Each change is kept in lab_no_changes.
--
-- A number moved ahead of the count (NV-00005 -> NV-00007 while 5 is newest)
-- stays taken: lab_next_lab_no() now steps over numbers in use, so later
-- orders get 6, then 8.
--
-- Needs 20261211120000_lab_number_format.sql. Safe to run twice. No existing
-- order is changed.

begin;

do $$
begin
  if to_regprocedure('public.lab_next_lab_no(uuid)') is null then
    raise exception 'Apply 20261211120000_lab_number_format.sql first';
  end if;
end;
$$;

create table if not exists public.lab_no_changes (
  id         bigint generated always as identity primary key,
  visit_id   uuid not null references public.lab_visits (id) on delete cascade,
  old_lab_no text not null,
  new_lab_no text not null,
  changed_by uuid default auth.uid(),
  changed_at timestamptz not null default now()
);
create index if not exists lab_no_changes_visit_idx on public.lab_no_changes (visit_id);
alter table public.lab_no_changes enable row level security;
drop policy if exists "staff read" on public.lab_no_changes;
create policy "staff read" on public.lab_no_changes
  for select to authenticated using (public.is_staff_or_admin());
-- Written only by the function below.
revoke all on public.lab_no_changes from public, anon, authenticated;
grant select on public.lab_no_changes to authenticated;

-- Same as before, but steps over a number staff have already moved an order to.
create or replace function public.lab_next_lab_no(p_doctor uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_prefix text;
  v_lab_no text;
  n        integer;
begin
  if not public.is_staff_or_admin() then
    raise exception 'Staff only' using errcode = '42501';
  end if;
  select d.lab_prefix into v_prefix from public.lab_doctors d where d.id = p_doctor;
  v_prefix := coalesce(v_prefix, 'NV');
  loop
    insert into public.lab_counters as c (key, last) values ('labno:' || v_prefix, 1)
      on conflict (key) do update set last = c.last + 1
      returning last into n;
    -- lpad cuts a longer number short, so never pad to less than its own length.
    v_lab_no := v_prefix || '-' || lpad(n::text, greatest(5, length(n::text)), '0');
    exit when not exists (select 1 from public.lab_visits v where v.lab_no = v_lab_no);
  end loop;
  return v_lab_no;
end;
$$;
revoke execute on function public.lab_next_lab_no(uuid) from public, anon;
grant execute on function public.lab_next_lab_no(uuid) to authenticated;

create or replace function public.lab_change_lab_no(p_visit uuid, p_lab_no text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  c_reach  constant integer := 10;
  v_old    text;
  v_status text;
  v_report uuid;
  v_new    text := upper(btrim(coalesce(p_lab_no, '')));
  v_start  text;     -- 'NV-' or '261211-'
  v_digits integer;  -- how many digits follow it
  v_from   bigint;
  v_to     bigint;
  v_last   bigint;
begin
  if not public.is_staff_or_admin() then
    raise exception 'Staff only' using errcode = '42501';
  end if;

  select lab_no, status::text, report_id into v_old, v_status, v_report
  from public.lab_visits where id = p_visit for update;
  if v_old is null then
    raise exception 'This order was not found.' using errcode = 'P0002';
  end if;
  if v_new = v_old then
    return v_old;
  end if;
  if v_report is not null or v_status = 'published'
     or exists (select 1 from public.reports r where r.file_path like '%/' || v_old || '.pdf') then
    raise exception 'The report is already released with %, so its number can''t change.', v_old;
  end if;

  -- Same letters (or date) and the same number of digits.
  v_start := substring(v_old from '^([A-Z]{2,5}-|[0-9]{6}-)[0-9]+$');
  v_digits := length(v_old) - length(v_start);
  if v_start is null then
    raise exception '% can''t be changed.', v_old;
  end if;
  if v_new !~ ('^' || v_start || '[0-9]{' || v_digits || '}$') then
    raise exception 'Keep the same format: % and % digits.', v_start, v_digits;
  end if;

  v_from := substring(v_old from length(v_start) + 1)::bigint;
  v_to := substring(v_new from length(v_start) + 1)::bigint;
  if v_to < 1 then
    raise exception 'The number has to be 1 or more.';
  end if;
  if abs(v_to - v_from) > c_reach then
    raise exception 'Choose a number within % of %.', c_reach, v_old;
  end if;

  -- Holding the count makes a new order wait, so it can't be given this number meanwhile.
  select last into v_last from public.lab_counters
  where key = case when v_start ~ '^[A-Z]' then 'labno:' else 'lab:' end || rtrim(v_start, '-')
  for update;
  if v_to > greatest(coalesce(v_last, 0), v_from) and v_to > coalesce(v_last, v_from) + c_reach then
    raise exception 'That''s too far ahead of the newest number, %.', v_start || lpad(v_last::text, v_digits, '0');
  end if;

  if exists (select 1 from public.lab_visits v where v.lab_no = v_new) then
    raise exception '% is already used by another order.', v_new;
  end if;
  if exists (select 1 from public.reports r where r.file_path like '%/' || v_new || '.pdf') then
    raise exception '% is already used on a released report.', v_new;
  end if;

  begin
    update public.lab_visits set lab_no = v_new where id = p_visit;
  exception when unique_violation then
    raise exception '% is already used by another order.', v_new;
  end;
  insert into public.lab_no_changes (visit_id, old_lab_no, new_lab_no) values (p_visit, v_old, v_new);
  return v_new;
end;
$$;
revoke execute on function public.lab_change_lab_no(uuid, text) from public, anon;
grant execute on function public.lab_change_lab_no(uuid, text) to authenticated;

commit;
