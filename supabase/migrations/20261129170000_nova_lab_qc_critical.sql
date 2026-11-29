-- Nova Lab: critical-value call log and internal quality control (QC).
--
-- lab_critical_calls  who was told about a critical result, how, and whether
--                     they read it back. A permanent record: staff can add
--                     rows but never edit or delete them.
-- lab_qc_materials    control material and lot (e.g. "Level 1, lot 12345").
-- lab_qc_targets      expected mean and SD for each parameter on that lot.
-- lab_qc_runs         each QC result, with the Westgard outcome worked out in
--                     the app (accepted / warning / rejected) and any action.
--
-- Staff only. Additive. Depends on 20261129140000_nova_lab_core.sql.

begin;

create table if not exists public.lab_critical_calls (
  id            uuid primary key default gen_random_uuid(),
  result_id     uuid not null references public.lab_results (id) on delete restrict,
  visit_id      uuid not null references public.lab_visits (id) on delete restrict,
  informed_name text not null check (length(btrim(informed_name)) > 1),
  informed_role text not null default 'doctor' check (informed_role in ('doctor', 'patient', 'relative', 'nurse', 'other')),
  phone         text,
  method        text not null default 'call' check (method in ('call', 'whatsapp', 'in_person', 'other')),
  read_back     boolean not null default false,
  note          text,
  called_by     uuid default auth.uid(),
  called_at     timestamptz not null default now()
);
create index if not exists lab_critical_calls_visit_idx on public.lab_critical_calls (visit_id);

create table if not exists public.lab_qc_materials (
  id           uuid primary key default gen_random_uuid(),
  name         text not null check (length(btrim(name)) > 1),
  level        text,
  lot_no       text not null,
  expiry_date  date,
  is_active    boolean not null default true,
  created_at   timestamptz not null default now(),
  unique (name, lot_no)
);

create table if not exists public.lab_qc_targets (
  material_id  uuid not null references public.lab_qc_materials (id) on delete cascade,
  parameter_id uuid not null references public.lab_parameters (id) on delete restrict,
  mean         numeric not null,
  sd           numeric not null check (sd > 0),
  primary key (material_id, parameter_id)
);

create table if not exists public.lab_qc_runs (
  id           uuid primary key default gen_random_uuid(),
  material_id  uuid not null references public.lab_qc_materials (id) on delete restrict,
  parameter_id uuid not null references public.lab_parameters (id) on delete restrict,
  value        numeric not null,
  outcome      text not null check (outcome in ('accepted', 'warning', 'rejected')),
  rules        text[] not null default '{}',       -- e.g. {1-2s} or {1-3s,R-4s}
  instrument   text,
  action_note  text,                               -- what was done after a warning or rejection
  run_at       timestamptz not null default now(),
  created_by   uuid default auth.uid()
);
create index if not exists lab_qc_runs_series_idx on public.lab_qc_runs (material_id, parameter_id, run_at desc);

-- QC runs are a record too: values can't be changed. Only the action note can
-- be filled in later.
create or replace function public.lab_qc_runs_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'QC runs cannot be deleted' using errcode = '42501';
  end if;
  if new.value is distinct from old.value or new.outcome is distinct from old.outcome or new.rules is distinct from old.rules
     or new.material_id is distinct from old.material_id or new.parameter_id is distinct from old.parameter_id or new.run_at is distinct from old.run_at then
    raise exception 'Only the action note of a QC run can be changed' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists lab_qc_runs_guard on public.lab_qc_runs;
create trigger lab_qc_runs_guard before update or delete on public.lab_qc_runs
  for each row execute function public.lab_qc_runs_guard();

do $$
declare t text;
begin
  foreach t in array array['lab_critical_calls', 'lab_qc_materials', 'lab_qc_targets', 'lab_qc_runs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', 'staff only', t);
    execute format(
      'create policy %I on public.%I for all to authenticated using (public.is_staff_or_admin()) with check (public.is_staff_or_admin())',
      'staff only', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
end;
$$;

-- Critical calls: add and read only.
grant select, insert on public.lab_critical_calls to authenticated;
grant select, insert, update, delete on public.lab_qc_materials, public.lab_qc_targets to authenticated;
grant select, insert, update on public.lab_qc_runs to authenticated;

commit;
