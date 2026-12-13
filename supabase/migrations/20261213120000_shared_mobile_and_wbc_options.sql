-- 1. Family members can share a mobile.
--
-- The patient register refused a second person with a mobile already saved for
-- someone else, so New order failed with "That code is already used" when, say,
-- a son came in on his mother's number. The app already expects shared phones
-- (it matches a patient by mobile AND name, and Upload a report asks "Is this the
-- same patient?"), so drop the one-person-per-mobile rule and keep a plain index
-- for lookups.
--
-- Stops without changing anything if a database function relies on the rule,
-- because such a function would break: an INSERT INTO patients with ON CONFLICT,
-- or ON CONFLICT ON CONSTRAINT naming one of the mobile rules. (An earlier
-- version also stopped on lab_register_visit, which only mentions patients,
-- mobile and an unrelated ON CONFLICT on results; it relies on nothing here.)
--
-- 2. CBC "Abnormalities of leucocytes" becomes a picklist.
--
-- Safe to run twice. No patient, order or result row is changed or deleted;
-- results already typed for this line keep their wording.

begin;

do $$
declare
  r record;
  users text;
begin
  select string_agg(p.oid::regprocedure::text, ', ') into users
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and (
       -- One statement that adds a patient and handles a clash (";" ends a statement).
       p.prosrc ~* 'insert\s+into\s+("?public"?\s*\.\s*)?"?patients"?[^;]*on\s+conflict'
       or exists (
         select 1 from pg_constraint c
          where c.conrelid = 'public.patients'::regclass
            and c.contype = 'u'
            and pg_get_constraintdef(c.oid) ~* 'mobile'
            and p.prosrc ~* ('on\s+conflict\s+on\s+constraint\s+"?' || c.conname || '\M')
       )
     );
  if users is not null then
    raise exception 'Not changed: these functions may rely on one patient per mobile: %', users;
  end if;

  -- Unique rules on the mobile columns: constraints first, then bare unique indexes.
  for r in
    select c.conname
      from pg_constraint c
     where c.conrelid = 'public.patients'::regclass
       and c.contype = 'u'
       and pg_get_constraintdef(c.oid) ~* 'mobile'
  loop
    execute format('alter table public.patients drop constraint %I', r.conname);
    raise notice 'Dropped constraint %', r.conname;
  end loop;

  for r in
    select i.indexrelid::regclass::text as idx
      from pg_index i
     where i.indrelid = 'public.patients'::regclass
       and i.indisunique
       and not i.indisprimary
       and pg_get_indexdef(i.indexrelid) ~* 'mobile'
       and not exists (select 1 from pg_constraint c where c.conindid = i.indexrelid)
  loop
    execute format('drop index %s', r.idx);
    raise notice 'Dropped unique index %', r.idx;
  end loop;
end;
$$;

create index if not exists patients_mobile_idx on public.patients (mobile);
create index if not exists patients_normalized_mobile_idx on public.patients (normalized_mobile);

update public.lab_parameters
   set result_type = 'option',
       options = array['Normal', 'Leucocytosis', 'Eosinophilia', 'Leucopenia', 'Neutrophilic leucocytosis']
 where code = 'PS_WBC'
   and result_type in ('text', 'option');

commit;
