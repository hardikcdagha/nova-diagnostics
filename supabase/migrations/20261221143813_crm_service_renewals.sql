-- Draft service invoices only. No lab writes, provider charges or emails.
create unique index crm_service_period on public.crm_records(workspace,related,(details->>'Service date'))
 where kind='invoices' and related like 'subscriptions:%' and details ? 'Service date';
create function public.crm_renew(org text, plan_id uuid, expected timestamptz) returns uuid
language plpgsql security invoker set search_path='' as $$
declare plan public.crm_records; invoice uuid; next_day date; cadence text;
begin
 select * into plan from public.crm_records where workspace=org and kind='subscriptions' and id=plan_id and not archived for update;
 if not found or plan.updated_at is distinct from expected or plan.stage<>'Active' or plan.due is null or coalesce(plan.amount,0)<=0 or nullif(trim(plan.details->>'Customer'),'') is null then raise exception 'Check service plan';end if;
 cadence:=plan.details->>'Billing period';
 next_day:=case cadence when 'Monthly' then (plan.due+interval '1 month')::date when 'Quarterly' then (plan.due+interval '3 months')::date when 'Yearly' then (plan.due+interval '1 year')::date end;
 if next_day is null then raise exception 'Missing billing period';end if;
 insert into public.crm_records(workspace,kind,title,related,stage,owner_name,amount,due,details)
 values(org,'invoices',left(plan.title,216)||' · '||plan.due::text,'subscriptions:'||plan.id,'Draft',plan.owner_name,plan.amount,plan.due,
 jsonb_build_object('Customer',plan.details->>'Customer','Line items',plan.title,'Service date',plan.due,'Linked record',plan.title)) returning id into invoice;
 update public.crm_records set due=next_day where workspace=org and id=plan_id;
 return invoice;
end $$;
revoke all on function public.crm_renew(text,uuid,timestamptz) from public,anon;
grant execute on function public.crm_renew(text,uuid,timestamptz) to authenticated;
