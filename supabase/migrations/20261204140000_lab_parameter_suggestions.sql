-- Suggestions for free-text results that staff type often, such as the CBC
-- peripheral smear rows (Abnormalities of leucocytes / erythrocytes,
-- Platelets on smear). The results screen suggests these as staff type, and
-- learns a new value each time one is saved, shared by all staff.
--
-- One list per parameter. A value is stored once per parameter, ignoring
-- case; use_count goes up each time a result is saved with it, so the
-- most-used values are suggested first.
--
-- Staff only: signed-in staff can read and add suggestions; patients and
-- visitors cannot see or change them. Nobody can edit or delete through the
-- API; use_count only moves through lab_learn_suggestions().
--
-- Additive: one new table, one function, and a "Normal" suggestion for the
-- three smear parameters. No existing row, column or policy is changed.
-- Safe to run more than once.
--
-- Depends on: public.lab_parameters, public.is_staff_or_admin(),
-- public.nova_touch_updated_at().

begin;

create table if not exists public.lab_parameter_suggestions (
  id           uuid primary key default gen_random_uuid(),
  parameter_id uuid not null references public.lab_parameters(id) on delete cascade,
  value        text not null check (value = btrim(value) and length(value) between 1 and 200),
  use_count    integer not null default 1 check (use_count >= 0),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create unique index if not exists lab_parameter_suggestions_value_key
  on public.lab_parameter_suggestions (parameter_id, lower(value));

drop trigger if exists lab_parameter_suggestions_touch on public.lab_parameter_suggestions;
create trigger lab_parameter_suggestions_touch
  before update on public.lab_parameter_suggestions
  for each row execute function public.nova_touch_updated_at();

alter table public.lab_parameter_suggestions enable row level security;

drop policy if exists "staff read suggestions" on public.lab_parameter_suggestions;
create policy "staff read suggestions" on public.lab_parameter_suggestions
  for select to authenticated using (public.is_staff_or_admin());

drop policy if exists "staff add suggestions" on public.lab_parameter_suggestions;
create policy "staff add suggestions" on public.lab_parameter_suggestions
  for insert to authenticated with check (public.is_staff_or_admin());

revoke all on public.lab_parameter_suggestions from public, anon, authenticated;
grant select, insert on public.lab_parameter_suggestions to authenticated;

-- Learn values from saved results: adds new ones, counts repeat ones.
-- p_items is a JSON array of {"parameter_id": uuid, "value": text}. Blank
-- values, values over 200 characters and unknown parameters are skipped.
create or replace function public.lab_learn_suggestions(p_items jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_staff_or_admin() then
    raise exception 'Only staff can add suggestions' using errcode = '42501';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) > 100 then
    raise exception 'Send up to 100 suggestions as a list' using errcode = '22023';
  end if;

  insert into public.lab_parameter_suggestions as s (parameter_id, value)
  select distinct on (x.parameter_id, lower(btrim(x.value))) x.parameter_id, btrim(x.value)
  from jsonb_to_recordset(p_items) as x(parameter_id uuid, value text)
  where x.parameter_id is not null
    and length(btrim(coalesce(x.value, ''))) between 1 and 200
    and exists (select 1 from public.lab_parameters p where p.id = x.parameter_id)
  on conflict (parameter_id, lower(value))
  do update set use_count = s.use_count + 1;
end;
$$;
revoke execute on function public.lab_learn_suggestions(jsonb) from public, anon;
grant execute on function public.lab_learn_suggestions(jsonb) to authenticated;

-- Start each smear list with "Normal" (use_count 0, so real use ranks above it).
insert into public.lab_parameter_suggestions (parameter_id, value, use_count)
select p.id, 'Normal', 0
from public.lab_parameters p
where p.result_type = 'text'
  and (p.code in ('PS_WBC', 'PS_RBC', 'PS_PLT')
       or lower(p.name) in ('abnormalities of leucocytes', 'abnormalities of erythrocytes', 'platelets on smear'))
on conflict (parameter_id, lower(value)) do nothing;

commit;
