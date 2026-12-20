-- Staff can see, and choose, an order's lab number while making the order.
--
--   lab_peek_lab_no(referrer)            the number the next order would get; uses nothing up
--   lab_lab_no_problem(referrer, number) why a typed number can't be used, or null when it is free
--   lab_register_visit_as(order, number) makes the order with that number
--
-- Any free number can be chosen (one left by a deleted order, say), up to 10
-- past the newest one given out. The order and its number are saved together
-- or not at all. The number the order would have had isn't used up: choose
-- NV-00048 when NV-00050 was next, and the next order still gets NV-00050.
--
-- Needs 20261211180000_lab_number_edit.sql. Safe to run twice. No existing
-- order, report or bill is changed.

begin;

do $$
begin
  if to_regprocedure('public.lab_change_lab_no(uuid, text)') is null then
    raise exception 'Apply 20261211180000_lab_number_edit.sql first';
  end if;
end;
$$;

create or replace function public.lab_peek_lab_no(p_doctor uuid)
returns text language plpgsql stable security definer set search_path = '' as $$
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
  select c.last into n from public.lab_counters c where c.key = 'labno:' || v_prefix;
  n := coalesce(n, 0);
  -- The same steps as lab_next_lab_no(), without counting.
  loop
    n := n + 1;
    v_lab_no := v_prefix || '-' || lpad(n::text, greatest(5, length(n::text)), '0');
    exit when not exists (select 1 from public.lab_visits v where v.lab_no = v_lab_no);
  end loop;
  return v_lab_no;
end;
$$;
revoke execute on function public.lab_peek_lab_no(uuid) from public, anon;
grant execute on function public.lab_peek_lab_no(uuid) to authenticated;

create or replace function public.lab_lab_no_problem(p_doctor uuid, p_lab_no text)
returns text language plpgsql stable security definer set search_path = '' as $$
declare
  c_ahead  constant integer := 10;
  v_prefix text;
  v_last   integer;
  n        bigint;
begin
  if not public.is_staff_or_admin() then
    raise exception 'Staff only' using errcode = '42501';
  end if;
  select d.lab_prefix into v_prefix from public.lab_doctors d where d.id = p_doctor;
  v_prefix := coalesce(v_prefix, 'NV');
  if p_lab_no is null or p_lab_no !~ ('^' || v_prefix || '-[0-9]{5,9}$') then
    return 'Keep the same format: ' || v_prefix || '- and 5 digits.';
  end if;
  n := substring(p_lab_no from length(v_prefix) + 2)::bigint;
  if n < 1 then
    return 'The number has to be 1 or more.';
  end if;
  if p_lab_no <> v_prefix || '-' || lpad(n::text, greatest(5, length(n::text)), '0') then
    return 'Keep the same format: ' || v_prefix || '- and 5 digits.';
  end if;
  select c.last into v_last from public.lab_counters c where c.key = 'labno:' || v_prefix;
  if n > coalesce(v_last, 0) + c_ahead then
    return case when coalesce(v_last, 0) = 0 then 'That''s too far ahead. No number is given out yet.'
      else 'That''s too far ahead of the newest number, ' || v_prefix || '-' || lpad(v_last::text, greatest(5, length(v_last::text)), '0') || '.' end;
  end if;
  if exists (select 1 from public.lab_visits v where v.lab_no = p_lab_no) then
    return p_lab_no || ' is already used by another order.';
  end if;
  if exists (select 1 from public.reports r where r.file_path like '%/' || p_lab_no || '.pdf') then
    return p_lab_no || ' is already used on a released report.';
  end if;
  return null;
end;
$$;
revoke execute on function public.lab_lab_no_problem(uuid, text) from public, anon;
grant execute on function public.lab_lab_no_problem(uuid, text) to authenticated;

create or replace function public.lab_register_visit_as(p jsonb, p_lab_no text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_new     text := upper(btrim(coalesce(p_lab_no, '')));
  v_made    jsonb;
  v_given   text;
  v_problem text;
begin
  if not public.is_staff_or_admin() then
    raise exception 'Staff only' using errcode = '42501';
  end if;
  v_problem := public.lab_lab_no_problem(nullif(p->>'doctor_id', '')::uuid, v_new);
  if v_problem is not null then
    raise exception '%', v_problem;
  end if;
  -- Also holds the count, so no other order can be given a number until this one is saved.
  v_made := public.lab_register_visit(p);
  v_given := v_made->>'lab_no';
  if v_given = v_new then
    return v_made;
  end if;
  -- Taken by someone else in that moment: raising undoes this order too.
  begin
    update public.lab_visits set lab_no = v_new where id = (v_made->>'visit_id')::uuid;
  exception when unique_violation then
    raise exception '% is already used by another order.', v_new;
  end;
  -- The number it would have had goes back, for the next order.
  update public.lab_counters c set last = c.last - 1
   where c.key = 'labno:' || split_part(v_given, '-', 1) and c.last = split_part(v_given, '-', 2)::integer;
  return jsonb_set(v_made, '{lab_no}', to_jsonb(v_new));
end;
$$;
revoke execute on function public.lab_register_visit_as(jsonb, text) from public, anon;
grant execute on function public.lab_register_visit_as(jsonb, text) to authenticated;

commit;
