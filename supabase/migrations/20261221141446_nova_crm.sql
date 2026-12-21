-- CRM-only objects. Provision additional organizations through trusted administration.
create table public.crm_workspaces (
 slug text primary key, name text not null, industry text not null, currency text not null, zone text not null
);
insert into public.crm_workspaces values ('nova','Nova Diagnostics','healthcare','INR','Asia/Kolkata');
create table public.crm_members (
 workspace text references public.crm_workspaces, user_id uuid references auth.users, manager boolean not null default false,
 primary key(workspace,user_id), check(workspace <> 'nova')
);
create table public.crm_records (
 workspace text not null references public.crm_workspaces,
 id uuid default gen_random_uuid(), primary key(workspace,id),
 kind text not null check(kind ~ '^[a-z][a-z_]{0,39}$'),
 title text not null check(length(trim(title)) between 1 and 240),
 stage text not null, owner_name text, due date, amount numeric(14,2),
 related text, details jsonb not null default '{}' check(jsonb_typeof(details)='object' and octet_length(details::text)<64000),
 archived boolean not null default false,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index crm_queue on public.crm_records(workspace,kind,archived,updated_at desc);
create index crm_related on public.crm_records(workspace,related);
create table public.crm_history (
 workspace text not null, record_id uuid not null, actor uuid not null, action text not null,
 happened_at timestamptz not null default clock_timestamp(), prior_stage text, stage text,
 foreign key(workspace,record_id) references public.crm_records
);
create index crm_timeline on public.crm_history(workspace,record_id,happened_at desc);
alter table public.crm_workspaces enable row level security;
alter table public.crm_members enable row level security;
alter table public.crm_records enable row level security;
alter table public.crm_history enable row level security;
revoke all on public.crm_workspaces,public.crm_members,public.crm_records,public.crm_history from public, anon, authenticated;
grant select on public.crm_workspaces,public.crm_members,public.crm_records,public.crm_history to authenticated;
grant insert(workspace,kind,title,stage,owner_name,due,amount,related,details),
 update(title,stage,owner_name,due,amount,related,details,archived) on public.crm_records to authenticated;
create policy membership on public.crm_members for select to authenticated using(user_id=(select auth.uid()));
create function public.crm_access(org text, privileged boolean default false) returns boolean
language sql stable security invoker set search_path='' as $$
 select case when org='nova' then exists(select from public.staff_users s where s.user_id=(select auth.uid()) and s.active and (not privileged or s.role='admin'))
 else exists(select from public.crm_members m where m.workspace=org and m.user_id=(select auth.uid()) and (not privileged or m.manager)) end
$$;
revoke all on function public.crm_access(text,boolean) from public,anon;
grant execute on function public.crm_access(text,boolean) to authenticated;
create policy workspace_read on public.crm_workspaces for select to authenticated using(public.crm_access(slug));
create policy timeline_read on public.crm_history for select to authenticated using(public.crm_access(workspace));
create policy records_read on public.crm_records for select to authenticated using(public.crm_access(workspace));
create policy records_add on public.crm_records for insert to authenticated with check(public.crm_access(workspace,kind in ('rules','fields','settings')));
create policy records_edit on public.crm_records for update to authenticated using(public.crm_access(workspace,kind in ('rules','fields','settings'))) with check(public.crm_access(workspace,kind in ('rules','fields','settings')));
create function public.crm_stamp() returns trigger language plpgsql set search_path='' as $$
begin
 new.updated_at=clock_timestamp();
 return new;
end $$;
create trigger crm_stamp before update on public.crm_records for each row execute function public.crm_stamp();
create function public.crm_activity() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.crm_history(workspace,record_id,actor,action,prior_stage,stage)
 values(new.workspace,new.id,auth.uid(),case when tg_op='INSERT' then 'Created' when new.archived and not old.archived then 'Archived' when old.archived and not new.archived then 'Restored' else 'Updated' end,old.stage,new.stage);
 if new.kind not in ('tasks','rules','fields','settings') and not new.archived and (tg_op='INSERT' or old.stage is distinct from new.stage) then
   insert into public.crm_records(workspace,kind,title,stage,owner_name,due,related)
   select new.workspace,'tasks',left(r.title || ' · ' || new.title,240),'Open',coalesce(r.owner_name,new.owner_name),
    (now() at time zone w.zone)::date + case when r.details->>'Delay in days' ~ '^[0-9]{1,3}$' then (r.details->>'Delay in days')::int else 0 end,
    new.kind||':'||new.id
   from public.crm_records r join public.crm_workspaces w on w.slug=r.workspace
   where r.workspace=new.workspace and r.kind='rules' and r.stage='Active' and not r.archived
   and r.details->>'Module'=new.kind and r.details->>'When stage becomes'=new.stage;
 end if;
 return null;
end $$;
revoke all on function public.crm_activity(),public.crm_stamp() from public,anon,authenticated;
create trigger crm_activity after insert or update on public.crm_records for each row execute function public.crm_activity();
