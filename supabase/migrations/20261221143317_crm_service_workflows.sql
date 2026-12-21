-- Customers never get access to staff CRM records or notes.
create table public.crm_requests(
 id uuid primary key default gen_random_uuid(),
 workspace text not null default 'nova' references public.crm_workspaces,
 customer uuid not null default auth.uid() references auth.users,
 subject text not null check(length(trim(subject)) between 1 and 150),
 message text not null check(length(trim(message)) between 1 and 4000),
 response text check(length(response)<=4000),
 status text not null default 'Open' check(status in ('Open','In progress','Resolved')),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create index crm_requests_customer on public.crm_requests(customer,created_at desc);
create index crm_requests_queue on public.crm_requests(workspace,status,updated_at desc);
alter table public.crm_requests enable row level security;
revoke all on public.crm_requests from public,anon,authenticated;
grant select,insert(subject,message),update(response,status) on public.crm_requests to authenticated;
create policy customer_create on public.crm_requests for insert to authenticated with check(customer=(select auth.uid()) and workspace='nova');
create policy request_read on public.crm_requests for select to authenticated using(customer=(select auth.uid()) or public.crm_access(workspace));
create policy request_reply on public.crm_requests for update to authenticated using(public.crm_access(workspace)) with check(public.crm_access(workspace));
create trigger crm_request_stamp before update on public.crm_requests for each row execute function public.crm_stamp();

-- Immutable private attachments, limited to 2 MiB decoded. No public URLs.
create table public.crm_files(
 version_id bigint generated always as identity primary key,
 workspace text not null,record_id uuid not null,
 filename text not null check(length(filename) between 1 and 180),
 content text not null check(octet_length(content) between 4 and 2796204 and content !~ '[^a-zA-Z0-9+/=]'),
 uploaded_by uuid not null default auth.uid(),created_at timestamptz not null default now(),
 foreign key(workspace,record_id) references public.crm_records
);
create index crm_file_lookup on public.crm_files(workspace,record_id,version_id desc);
alter table public.crm_files enable row level security;
revoke all on public.crm_files from public,anon,authenticated;
grant select, insert(workspace,record_id,filename,content) on public.crm_files to authenticated;
create policy versions_read on public.crm_files for select to authenticated using(public.crm_access(workspace));
create policy versions_add on public.crm_files for insert to authenticated with check(public.crm_access(workspace) and exists(select from public.crm_records r where r.workspace=crm_files.workspace and r.id=crm_files.record_id and r.kind='documents' and not r.archived));

-- Require management for campaign approval and for changes after approval.
create function public.crm_workflow_guard() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if new.kind='campaigns' and (new.stage<>'Draft' or (tg_op='UPDATE' and old.stage<>'Draft')) and not public.crm_access(new.workspace,true) then
 raise exception 'Campaign approval requires a manager' using errcode='42501';
 end if;
 if new.kind='tasks' and tg_op='UPDATE' and old.stage<>'Completed' and new.stage='Completed' and not new.archived
 and new.due is not null and new.details->>'Repeat' in ('Daily','Weekly','Monthly') then
 insert into public.crm_records(workspace,kind,title,stage,owner_name,related,due,details)
 select new.workspace,'tasks',new.title,'Open',new.owner_name,new.related,
 (new.due+case new.details->>'Repeat' when 'Daily' then interval '1 day' when 'Weekly' then interval '7 days' else interval '1 month' end)::date,
 new.details||jsonb_build_object('Previous task',new.id)
 where not exists(select from public.crm_records where workspace=new.workspace and kind='tasks' and details->>'Previous task'=new.id::text);
 end if;
 return new;
end $$;
revoke all on function public.crm_workflow_guard() from public,anon,authenticated;
create trigger crm_workflow_guard before insert or update on public.crm_records for each row execute function public.crm_workflow_guard();

-- Separate from clinical lab payments. Serialize receipts on their CRM invoice.
create function public.crm_receive(invoice uuid, org text, expected timestamptz, paid numeric, method text, receipt text) returns uuid language plpgsql security invoker set search_path='' as $$
declare inv public.crm_records; balance numeric; payment uuid;
begin
 select * into inv from public.crm_records where workspace=org and id=invoice and kind='invoices' and not archived for update;
 if not found or inv.updated_at is distinct from expected or inv.stage not in ('Issued','Part paid') or inv.amount is null then raise exception 'Refresh invoice'; end if;
 balance:=inv.amount-coalesce(nullif(inv.details->>'Amount received','')::numeric,0);
 if paid is null or paid<=0 or paid>balance or paid<>round(paid,2) or nullif(trim(method),'') is null then raise exception 'Invalid payment'; end if;
 insert into public.crm_records(workspace,kind,title,stage,amount,related,details)
 values(org,'payments',left('Receipt · '||inv.title,240),'Received',paid,'invoices:'||invoice,jsonb_build_object('Method',method,'Reference',receipt,'Linked record',inv.title)) returning id into payment;
 update public.crm_records set stage=case when paid=balance then 'Paid' else 'Part paid' end,details=inv.details||jsonb_build_object('Amount received',(inv.amount-balance+paid)::text)
 where workspace=org and id=invoice;
 return payment;
end $$;
revoke all on function public.crm_receive(uuid,text,timestamptz,numeric,text,text) from public,anon;
grant execute on function public.crm_receive(uuid,text,timestamptz,numeric,text,text) to authenticated;

-- A campaign run creates one draft per explicitly opted-in contact. Never infer consent
-- from a booking, report delivery or a shared mobile number.
create unique index crm_campaign_draft on public.crm_records(workspace,related,(details->>'Campaign ID')) where kind='calls' and details ? 'Campaign ID';
create function public.crm_prepare_campaign(campaign uuid, org text) returns integer language plpgsql security invoker set search_path='' as $$
declare c public.crm_records; n integer;
begin
 if not public.crm_access(org,true) then raise exception 'Manager required' using errcode='42501';end if;
 select * into c from public.crm_records where workspace=org and id=campaign and kind='campaigns' and stage in ('Approved','Running') and not archived for update;
 if not found or coalesce(c.details->>'Channel','')<>'Email' or nullif(trim(c.details->>'Audience'),'') is null or nullif(trim(c.details->>'Body'),'') is null then raise exception 'Configure campaign';end if;
 insert into public.crm_records(workspace,kind,title,stage,owner_name,related,details)
 select org,'calls',c.title,'Draft',c.owner_name,'contacts:'||p.id,
 jsonb_build_object('Campaign ID',c.id,'Linked record',p.title,'Channel','Email','Direction','Outbound','Email',p.details->>'Email','Body',c.details->>'Body')
 from public.crm_records p
 cross join lateral (select stage,details from public.crm_records t where t.workspace=org and t.kind='consents' and t.related='contacts:'||p.id and not t.archived and lower(t.details->>'Channel')='email' and lower(t.details->>'Purpose')='marketing' order by updated_at desc limit 1) pref
 where p.workspace=org and p.kind='contacts' and not p.archived and p.stage='Active' and p.details->>'Segment'=c.details->>'Audience'
 and pref.stage='Granted' and nullif(trim(pref.details->>'Evidence'),'') is not null and lower(pref.details->>'Email')=lower(p.details->>'Email')
 and position('@' in p.details->>'Email')>1 on conflict do nothing;
 get diagnostics n=row_count;
 return n;
end $$;
revoke all on function public.crm_prepare_campaign(uuid,text) from public,anon;
grant execute on function public.crm_prepare_campaign(uuid,text) to authenticated;

create function public.crm_claim_email(draft_id uuid, expected timestamptz) returns jsonb language plpgsql security invoker set search_path='' as $$
declare mail public.crm_records; pref public.crm_records;
begin
 select * into mail from public.crm_records where workspace='nova' and id=draft_id and kind='calls' and stage='Draft' and not archived and updated_at=expected for update;
 if not found or mail.details->>'Channel' is distinct from 'Email' or nullif(trim(mail.details->>'Body'),'') is null or nullif(trim(mail.details->>'Email'),'') is null then raise exception 'Check draft';end if;
 if mail.details ? 'Campaign ID' then
 if not public.crm_access('nova',true) or not exists(select from public.crm_records c join public.crm_records p on p.workspace=c.workspace
 where c.workspace='nova' and c.id::text=mail.details->>'Campaign ID' and c.kind='campaigns' and c.stage in ('Approved','Running') and not c.archived and c.details->>'Body'=mail.details->>'Body' and c.title=mail.title
 and p.kind='contacts' and p.stage='Active' and not p.archived and 'contacts:'||p.id=mail.related and p.details->>'Segment'=c.details->>'Audience' and p.details->>'Email'=mail.details->>'Email') then raise exception 'Approval required'; end if;
 select * into pref from public.crm_records where workspace='nova' and kind='consents' and related=mail.related and lower(details->>'Channel')='email' and lower(details->>'Purpose')='marketing' order by updated_at desc limit 1;
 if not found or pref.archived or pref.stage<>'Granted' or nullif(trim(pref.details->>'Evidence'),'') is null or lower(pref.details->>'Email') is distinct from lower(mail.details->>'Email') then raise exception 'Consent required'; end if;
 end if;
 update public.crm_records set stage='Sending' where workspace='nova' and id=draft_id;
 return jsonb_build_object('to',mail.details->>'Email','subject',mail.title,'text',mail.details->>'Body');
end $$;
revoke all on function public.crm_claim_email(uuid,timestamptz) from public,anon;
grant execute on function public.crm_claim_email(uuid,timestamptz) to authenticated;
