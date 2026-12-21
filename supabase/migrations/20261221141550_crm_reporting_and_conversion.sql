create index crm_member_lookup on public.crm_members(user_id);
alter table public.crm_history add column event_id bigint generated always as identity primary key;

-- Lead conversion runs inside the same transaction as the stage change.
create function public.crm_convert() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if new.kind='leads' and new.stage='Converted' and (tg_op='INSERT' or old.stage is distinct from new.stage) then
  insert into public.crm_records(workspace,kind,title,owner_name,related,stage,details)
  select new.workspace,'contacts',new.title,new.owner_name,'leads:'||new.id,'Active',
    jsonb_build_object('Linked record',new.title,'Phone',new.details->>'Phone','Email',new.details->>'Email','Company',new.details->>'Company','Source',new.details->>'Source')
  where not exists(select from public.crm_records where workspace=new.workspace and kind='contacts' and related='leads:'||new.id);
 end if;
 return null;
end $$;
revoke all on function public.crm_convert() from public,anon,authenticated;
create trigger crm_convert after insert or update on public.crm_records for each row execute function public.crm_convert();

create function public.crm_nova_summary(start_day date, end_day date) returns jsonb
language sql stable security invoker set search_path='' as $$
 select jsonb_build_object(
 'billed',(select coalesce(sum(total_inr),0) from public.lab_invoices where created_at>=start_day::timestamp at time zone 'Asia/Kolkata' and created_at<(end_day+1)::timestamp at time zone 'Asia/Kolkata'),
 'collected',(select coalesce(sum(amount_inr),0) from public.lab_payments where received_at>=start_day::timestamp at time zone 'Asia/Kolkata' and received_at<(end_day+1)::timestamp at time zone 'Asia/Kolkata'),
 'referrals',(select coalesce(jsonb_agg(t),'[]'::jsonb) from (
   select coalesce(nullif(doctor_name,''),'No referrer') as name,count(*) as visits,count(distinct patient_id) as patients
   from public.lab_visits where visit_date between start_day and end_day and status<>'cancelled'
   group by doctor_id,doctor_name order by count(*) desc limit 30) t),
 'forecast',(select coalesce(sum(amount*(details->>'Probability %')::numeric/100),0) from public.crm_records
   where workspace='nova' and kind='deals' and not archived and stage not in ('Won','Lost') and details->>'Probability %' ~ '^([0-9]{1,2}|100)$')
 ) where public.crm_access('nova') and end_day-start_day between 0 and 365
$$;
revoke all on function public.crm_nova_summary(date,date) from public,anon;
grant execute on function public.crm_nova_summary(date,date) to authenticated;
