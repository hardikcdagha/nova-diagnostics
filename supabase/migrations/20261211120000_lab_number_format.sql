-- Lab numbers: NV-00001, NV-00002 ... with an optional prefix per referrer.
--
-- Until now a lab number was the date and that day's count (261211-001). From
-- here on it is a prefix and one running number that never restarts:
--   NV-00001  every order, unless its referrer has a prefix of their own
--   SH-00001  orders from a referrer whose prefix is SH, counted separately
-- The prefix is set in Referring doctors. Numbers have at least five digits
-- (NV-99999 is followed by NV-100000) and a deleted order's number isn't
-- reused. Orders already made keep the number they have; bill numbers don't
-- change. Changing an order's referrer later doesn't renumber it.
--
-- lab_register_visit() is the body from 20261130120000_lab_visit_birthdate.sql
-- with one line changed (where the lab number comes from).
--
-- Apply only after the site version that understands the new numbers is live:
-- the older site shows a report with the new kind of number as an upload.
-- Safe to run twice. No existing order, report or bill is changed.

begin;

do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'lab_visits' and column_name = 'date_of_birth'
  ) then
    raise exception 'Apply 20261130120000_lab_visit_birthdate.sql first';
  end if;
end;
$$;

-- A referrer's own prefix. NV is Nova's, so no referrer can take it.
alter table public.lab_doctors
  add column if not exists lab_prefix text
  constraint lab_doctors_lab_prefix_check check (lab_prefix ~ '^[A-Z]{2,5}$' and lab_prefix <> 'NV');
create unique index if not exists lab_doctors_lab_prefix_key
  on public.lab_doctors (lab_prefix) where lab_prefix is not null;

-- The next lab number for an order from this referrer (null: no referrer).
create or replace function public.lab_next_lab_no(p_doctor uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_prefix text;
  n        integer;
begin
  if not public.is_staff_or_admin() then
    raise exception 'Staff only' using errcode = '42501';
  end if;
  select d.lab_prefix into v_prefix from public.lab_doctors d where d.id = p_doctor;
  v_prefix := coalesce(v_prefix, 'NV');
  insert into public.lab_counters as c (key, last) values ('labno:' || v_prefix, 1)
    on conflict (key) do update set last = c.last + 1
    returning last into n;
  -- lpad cuts a longer number short, so never pad to less than its own length.
  return v_prefix || '-' || lpad(n::text, greatest(5, length(n::text)), '0');
end;
$$;
revoke execute on function public.lab_next_lab_no(uuid) from public, anon;
grant execute on function public.lab_next_lab_no(uuid) to authenticated;

create or replace function public.lab_register_visit(p jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_visit   uuid;
  v_lab_no  text;
  v_bill_no text;
  v_invoice uuid;
  v_patient uuid := nullif(p->>'patient_id', '')::uuid;
  v_mobile  text := nullif(btrim(p->>'mobile'), '');
  v_name    text := btrim(p->>'patient_name');
  v_vt      uuid;
  v_sub     numeric(10, 2) := 0;
  t         record;
  pay       jsonb := p->'payment';
begin
  if not public.is_staff_or_admin() then
    raise exception 'Staff only' using errcode = '42501';
  end if;
  if jsonb_array_length(coalesce(p->'tests', '[]'::jsonb)) = 0 then
    raise exception 'Add at least one test';
  end if;

  -- Link to the patient register: same mobile and same name, else a new record.
  if v_patient is null and v_mobile is not null then
    select id into v_patient from public.patients
      where mobile = v_mobile and lower(btrim(full_name)) = lower(v_name)
      order by created_at limit 1;
    if v_patient is null then
      insert into public.patients (full_name, mobile, email, normalized_mobile, source, age, gender)
      values (v_name, v_mobile, nullif(lower(btrim(p->>'email')), ''), v_mobile, 'lab_registration',
              nullif(p->>'age_years', '')::int, p->>'sex')
      returning id into v_patient;
    end if;
  end if;

  v_lab_no := public.lab_next_lab_no(nullif(p->>'doctor_id', '')::uuid);
  insert into public.lab_visits (
    lab_no, patient_id, patient_name, age_years, age_months, age_days, date_of_birth, sex, mobile, email, address,
    doctor_id, doctor_name, centre_id, sample_source, home_collection_id, priority, clinical_notes,
    collected_at, status)
  values (
    v_lab_no, v_patient, v_name,
    nullif(p->>'age_years', '')::smallint, nullif(p->>'age_months', '')::smallint, nullif(p->>'age_days', '')::smallint,
    nullif(p->>'date_of_birth', '')::date,
    p->>'sex', v_mobile, nullif(lower(btrim(p->>'email')), ''), nullif(btrim(p->>'address'), ''),
    nullif(p->>'doctor_id', '')::uuid, nullif(btrim(p->>'doctor_name'), ''), nullif(p->>'centre_id', '')::uuid,
    coalesce(nullif(p->>'sample_source', ''), 'lab'), nullif(p->>'home_collection_id', '')::uuid,
    coalesce(nullif(p->>'priority', ''), 'routine'), nullif(btrim(p->>'clinical_notes'), ''),
    case when coalesce((p->>'collected')::boolean, false) then now() end,
    case when coalesce((p->>'collected')::boolean, false) then 'collected' else 'registered' end)
  returning id into v_visit;

  for t in
    select (x->>'test_id')::uuid as test_id, coalesce((x->>'price_inr')::numeric, 0) as price, ord
    from jsonb_array_elements(p->'tests') with ordinality as a(x, ord)
  loop
    insert into public.lab_visit_tests (visit_id, test_id, test_name, price_inr, position)
    select v_visit, lt.id, lt.name, t.price, t.ord from public.lab_tests lt where lt.id = t.test_id
    returning id into v_vt;
    if v_vt is null then
      raise exception 'Unknown test %', t.test_id;
    end if;
    v_sub := v_sub + t.price;

    insert into public.lab_results (visit_id, visit_test_id, parameter_id, panel_id, position, unit)
    select v_visit, v_vt, x.parameter_id, x.panel_id, x.pos, x.unit
    from (
      select pp.parameter_id, c.panel_id, c.position * 1000 + pp.position as pos, lp.unit
        from public.lab_test_components c
        join public.lab_panel_parameters pp on pp.panel_id = c.panel_id
        join public.lab_parameters lp on lp.id = pp.parameter_id
       where c.test_id = t.test_id
      union all
      select c.parameter_id, null, c.position * 1000, lp.unit
        from public.lab_test_components c
        join public.lab_parameters lp on lp.id = c.parameter_id
       where c.test_id = t.test_id and c.parameter_id is not null
    ) x
    order by x.pos
    on conflict (visit_test_id, parameter_id) do nothing;
    v_vt := null;
  end loop;

  v_bill_no := public.lab_next_number('bill');
  insert into public.lab_invoices (visit_id, bill_no, price_list_id, subtotal_inr, discount_inr, discount_note, bill_to, account_name)
  values (v_visit, v_bill_no, nullif(p->>'price_list_id', '')::uuid, v_sub,
          least(coalesce((p->>'discount_inr')::numeric, 0), v_sub), nullif(btrim(p->>'discount_note'), ''),
          coalesce(nullif(p->>'bill_to', ''), 'patient'), nullif(btrim(p->>'account_name'), ''))
  returning id into v_invoice;

  if pay is not null and coalesce((pay->>'amount_inr')::numeric, 0) > 0 then
    insert into public.lab_payments (invoice_id, amount_inr, mode, reference)
    values (v_invoice, (pay->>'amount_inr')::numeric, pay->>'mode', nullif(btrim(pay->>'reference'), ''));
  end if;

  return jsonb_build_object('visit_id', v_visit, 'lab_no', v_lab_no, 'bill_no', v_bill_no);
end;
$$;
revoke execute on function public.lab_register_visit(jsonb) from public, anon;
grant execute on function public.lab_register_visit(jsonb) to authenticated;

commit;
