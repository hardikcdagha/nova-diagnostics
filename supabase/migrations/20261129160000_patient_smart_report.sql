-- Smart report for the patient account: the signed-in patient's own verified
-- Nova Lab results, for on-screen reports and trends.
--
-- The lab tables stay staff-only. This one function returns, for the caller
-- only, visits that are published AND linked to a ready (not revoked) report
-- whose patient_email equals the caller's verified sign-in email. That is the
-- same rule the patient reports list already uses. Only verified results with
-- a value are returned. No ids of staff, no notes, no billing.
--
-- Depends on 20261129140000_nova_lab_core.sql.

begin;

create or replace function public.patient_lab_history()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me text := lower(btrim(coalesce(auth.email(), '')));
  out jsonb;
begin
  if me = '' then
    return '[]'::jsonb;
  end if;

  select coalesce(jsonb_agg(vis order by vis->>'published_at' desc), '[]'::jsonb)
  into out
  from (
    select jsonb_build_object(
      'visit_id', v.id,
      'lab_no', v.lab_no,
      'visit_date', v.visit_date,
      'published_at', v.published_at,
      'patient_name', v.patient_name,
      'age_years', v.age_years,
      'age_months', v.age_months,
      'age_days', v.age_days,
      'sex', v.sex,
      'doctor_name', v.doctor_name,
      'report_number', r.report_number,
      'results', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'parameter_id', res.parameter_id,
                 'code', p.code,
                 'name', coalesce(nullif(p.print_name, ''), p.name),
                 'department', coalesce(pn.department, p.department),
                 'panel', pn.name,
                 'test', vt.test_name,
                 'result_type', p.result_type,
                 'decimals', p.decimals,
                 'unit', res.unit,
                 'value_text', res.value_text,
                 'value_num', res.value_num,
                 'ref_low', res.ref_low,
                 'ref_high', res.ref_high,
                 'ref_text', res.ref_text,
                 'flag', res.flag,
                 'comment', res.comment,
                 'interpretation', p.interpretation,
                 'verified_at', res.verified_at)
               order by vt.position, res.position)
        from public.lab_results res
        join public.lab_visit_tests vt on vt.id = res.visit_test_id and vt.status <> 'cancelled'
        join public.lab_parameters p on p.id = res.parameter_id
        left join public.lab_panels pn on pn.id = res.panel_id
        where res.visit_id = v.id
          and res.status = 'verified'
          and (res.value_num is not null or coalesce(res.value_text, '') <> '')
      ), '[]'::jsonb)
    ) as vis
    from public.lab_visits v
    join public.reports r on r.id = v.report_id
    where v.status = 'published'
      and r.status = 'ready'
      and lower(btrim(r.patient_email)) = me
  ) s;

  return out;
end;
$$;

revoke execute on function public.patient_lab_history() from public, anon;
grant execute on function public.patient_lab_history() to authenticated;

commit;
