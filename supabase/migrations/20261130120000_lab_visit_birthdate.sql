-- Nova Lab: date of birth on each order.
--
-- The order form can take an optional date of birth and work out the age from
-- it. This keeps the birthdate itself, so a repeat patient's age is right
-- next time without asking again. Additive: one nullable column, and the
-- registration function stores it when the form sends it. Older orders keep
-- their typed age.

alter table public.lab_visits
  add column if not exists date_of_birth date
  check (date_of_birth is null or date_of_birth between date '1900-01-01' and current_date + 1);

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

  v_lab_no := public.lab_next_number('lab');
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
