-- Nova Lab: reagent and consumable inventory with automatic usage, plus a
-- one-call business summary for the Insights dashboard.
--
-- How usage works: each item has usage rules ("1 unit per CBC panel run").
-- When a result is entered for that panel, parameter or test, the matching
-- units count as used, plus the item's allowance for QC, calibration and
-- repeats. Nobody types consumption in by hand. Stock on hand is
--   packs received x units per pack - automatic usage - adjustments.
-- Usage is counted from the item's tracking_from date, so an opening stock
-- entry plus tracking_from = today starts the books cleanly.
--
-- Staff only. Additive. Depends on 20261129140000_nova_lab_core.sql.

begin;

-- ---------------------------------------------------------------------------
-- Items
-- ---------------------------------------------------------------------------
create table if not exists public.lab_inventory_items (
  id                 uuid primary key default gen_random_uuid(),
  name               text not null check (length(btrim(name)) > 1),
  category           text not null default 'reagent'
                     check (category in ('reagent', 'control', 'calibrator', 'consumable', 'kit', 'other')),
  unit_label         text not null default 'test',      -- what one unit is: test, ml, strip, piece
  pack_label         text not null default 'pack',      -- packet, kit, box, bottle
  units_per_pack     numeric(12, 2) not null check (units_per_pack > 0),
  overhead_pct       numeric(5, 2) not null default 0 check (overhead_pct between 0 and 300),
  reorder_level_packs numeric(10, 2) not null default 1 check (reorder_level_packs >= 0),
  lead_time_days     integer not null default 7 check (lead_time_days between 0 and 365),
  supplier           text,
  manufacturer       text,
  catalogue_no       text,
  storage            text check (storage is null or storage in ('room', '2-8C', '-20C', 'other')),
  tracking_from      date not null default (now() at time zone 'Asia/Kolkata')::date,
  is_active          boolean not null default true,
  notes              text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

-- Which work uses this item. Exactly one target per rule.
create table if not exists public.lab_inventory_rules (
  id             uuid primary key default gen_random_uuid(),
  item_id        uuid not null references public.lab_inventory_items (id) on delete cascade,
  panel_id       uuid references public.lab_panels (id) on delete cascade,
  parameter_id   uuid references public.lab_parameters (id) on delete cascade,
  test_id        uuid references public.lab_tests (id) on delete cascade,
  units_per_run  numeric(10, 3) not null default 1 check (units_per_run > 0),
  created_at     timestamptz not null default now(),
  constraint lab_inv_rule_one_target check (num_nonnulls(panel_id, parameter_id, test_id) = 1)
);
create index if not exists lab_inv_rules_item_idx on public.lab_inventory_rules (item_id);

-- Stock in: every pack received, with lot and expiry. Opening stock is a receipt too.
create table if not exists public.lab_inventory_receipts (
  id             uuid primary key default gen_random_uuid(),
  item_id        uuid not null references public.lab_inventory_items (id) on delete restrict,
  packs          numeric(10, 2) not null check (packs > 0),
  lot_no         text,
  expiry_date    date,
  cost_per_pack  numeric(12, 2) check (cost_per_pack is null or cost_per_pack >= 0),
  supplier       text,
  invoice_no     text,
  order_id       uuid,
  is_opening     boolean not null default false,
  received_on    date not null default (now() at time zone 'Asia/Kolkata')::date,
  received_by    uuid default auth.uid(),
  note           text,
  created_at     timestamptz not null default now()
);
create index if not exists lab_inv_receipts_item_idx on public.lab_inventory_receipts (item_id);

-- Manual changes: wastage, expired, extra QC, breakage, or a physical count correction.
create table if not exists public.lab_inventory_adjustments (
  id           uuid primary key default gen_random_uuid(),
  item_id      uuid not null references public.lab_inventory_items (id) on delete restrict,
  units        numeric(12, 2) not null check (units <> 0),   -- negative = used or lost, positive = found
  reason       text not null check (reason in ('wastage', 'expired', 'qc', 'calibration', 'repeat', 'breakage', 'count', 'manual_use', 'other')),
  note         text,
  happened_on  date not null default (now() at time zone 'Asia/Kolkata')::date,
  created_by   uuid default auth.uid(),
  created_at   timestamptz not null default now()
);
create index if not exists lab_inv_adj_item_idx on public.lab_inventory_adjustments (item_id);

-- Orders placed with suppliers, so "on order" is known and the year can be planned.
create table if not exists public.lab_inventory_orders (
  id            uuid primary key default gen_random_uuid(),
  item_id       uuid not null references public.lab_inventory_items (id) on delete restrict,
  packs         numeric(10, 2) not null check (packs > 0),
  supplier      text,
  ordered_on    date not null default (now() at time zone 'Asia/Kolkata')::date,
  expected_on   date,
  status        text not null default 'ordered' check (status in ('ordered', 'received', 'cancelled')),
  note          text,
  created_by    uuid default auth.uid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists lab_inv_orders_item_idx on public.lab_inventory_orders (item_id);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'lab_inv_receipt_order_fk') then
    alter table public.lab_inventory_receipts
      add constraint lab_inv_receipt_order_fk foreign key (order_id) references public.lab_inventory_orders (id) on delete set null;
  end if;
end;
$$;

-- Help the usage view find entered results quickly.
create index if not exists lab_results_panel_entered_idx on public.lab_results (panel_id, entered_at) where entered_at is not null;
create index if not exists lab_results_param_entered_idx on public.lab_results (parameter_id, entered_at) where entered_at is not null;

-- ---------------------------------------------------------------------------
-- Automatic usage, one row per item per day (India time)
-- ---------------------------------------------------------------------------
-- A panel counts once per ordered test that has at least one entered result in it.
-- A parameter counts once per entered result. A billable test counts once per
-- order that is not cancelled, on the visit date.
create or replace view public.lab_inventory_daily_usage
with (security_invoker = true) as
with runs as (
  select r.id as rule_id, r.item_id, r.units_per_run, x.day, x.runs
  from public.lab_inventory_rules r
  join lateral (
    select (min(res.entered_at) at time zone 'Asia/Kolkata')::date as day, 1 as runs, res.visit_test_id
    from public.lab_results res
    where r.panel_id is not null and res.panel_id = r.panel_id
      and res.entered_at is not null and res.status in ('entered', 'verified')
    group by res.visit_test_id
    union all
    select (res.entered_at at time zone 'Asia/Kolkata')::date, 1, res.visit_test_id
    from public.lab_results res
    where r.parameter_id is not null and res.parameter_id = r.parameter_id
      and res.entered_at is not null and res.status in ('entered', 'verified')
    union all
    select v.visit_date, 1, vt.id
    from public.lab_visit_tests vt
    join public.lab_visits v on v.id = vt.visit_id
    where r.test_id is not null and vt.test_id = r.test_id
      and vt.status <> 'cancelled' and v.status <> 'cancelled'
  ) x on true
)
select ru.item_id,
       ru.day,
       sum(ru.runs)::integer as runs,
       round(sum(ru.runs * ru.units_per_run) * (1 + i.overhead_pct / 100), 2) as units
from runs ru
join public.lab_inventory_items i on i.id = ru.item_id
where ru.day >= i.tracking_from
group by ru.item_id, ru.day, i.overhead_pct;

-- ---------------------------------------------------------------------------
-- Stock position per item
-- ---------------------------------------------------------------------------
create or replace view public.lab_inventory_stock
with (security_invoker = true) as
with today as (select (now() at time zone 'Asia/Kolkata')::date as d),
rec as (
  select item_id, sum(packs) as packs from public.lab_inventory_receipts group by item_id
),
adj as (
  select item_id, sum(units) as units from public.lab_inventory_adjustments group by item_id
),
use_all as (
  select item_id, sum(units) as units, sum(runs) as runs from public.lab_inventory_daily_usage group by item_id
),
use_30 as (
  select u.item_id, sum(u.units) as units
  from public.lab_inventory_daily_usage u, today
  where u.day > today.d - 30
  group by u.item_id
),
use_month as (
  select u.item_id, sum(u.units) as units, sum(u.runs) as runs
  from public.lab_inventory_daily_usage u, today
  where u.day >= date_trunc('month', today.d)::date
  group by u.item_id
),
ord as (
  select item_id, sum(packs) as packs from public.lab_inventory_orders where status = 'ordered' group by item_id
),
yr as (
  select item_id, sum(packs) as packs
  from public.lab_inventory_receipts, today
  where received_on >= date_trunc('year', today.d)::date and not is_opening
  group by item_id
),
exp as (
  select item_id, min(expiry_date) as next_expiry
  from public.lab_inventory_receipts, today
  where expiry_date is not null and expiry_date >= today.d
  group by item_id
)
select i.id as item_id,
       i.name,
       i.category,
       i.unit_label,
       i.pack_label,
       i.units_per_pack,
       i.overhead_pct,
       i.reorder_level_packs,
       i.lead_time_days,
       i.is_active,
       i.tracking_from,
       coalesce(rec.packs, 0) * i.units_per_pack as received_units,
       coalesce(use_all.units, 0) as auto_used_units,
       coalesce(use_all.runs, 0) as auto_runs,
       coalesce(adj.units, 0) as adjusted_units,
       round(coalesce(rec.packs, 0) * i.units_per_pack - coalesce(use_all.units, 0) + coalesce(adj.units, 0), 2) as on_hand_units,
       round((coalesce(rec.packs, 0) * i.units_per_pack - coalesce(use_all.units, 0) + coalesce(adj.units, 0)) / i.units_per_pack, 2) as on_hand_packs,
       coalesce(use_month.units, 0) as month_units,
       coalesce(use_month.runs, 0) as month_runs,
       round(coalesce(use_30.units, 0) / 30.0, 2) as avg_daily_units,
       case when coalesce(use_30.units, 0) > 0
            then floor((coalesce(rec.packs, 0) * i.units_per_pack - coalesce(use_all.units, 0) + coalesce(adj.units, 0)) / (use_30.units / 30.0))
       end as days_left,
       round(coalesce(use_30.units, 0) / 30.0 * 365 / i.units_per_pack, 1) as yearly_packs_needed,
       coalesce(ord.packs, 0) as on_order_packs,
       coalesce(yr.packs, 0) as received_this_year_packs,
       exp.next_expiry
from public.lab_inventory_items i
left join rec on rec.item_id = i.id
left join adj on adj.item_id = i.id
left join use_all on use_all.item_id = i.id
left join use_30 on use_30.item_id = i.id
left join use_month on use_month.item_id = i.id
left join ord on ord.item_id = i.id
left join yr on yr.item_id = i.id
left join exp on exp.item_id = i.id;

-- ---------------------------------------------------------------------------
-- Insights: everything the dashboard needs for a date range, in one call
-- ---------------------------------------------------------------------------
create or replace function public.lab_insights(p_from date, p_to date)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  result jsonb;
begin
  if not public.is_staff_or_admin() then
    raise exception 'Staff only' using errcode = '42501';
  end if;
  if p_to < p_from then
    raise exception 'The end date is before the start date';
  end if;

  with v as (
    select * from public.lab_visits
    where visit_date between p_from and p_to and status <> 'cancelled'
  ),
  vt as (
    select vt.* from public.lab_visit_tests vt join v on v.id = vt.visit_id where vt.status <> 'cancelled'
  ),
  inv as (
    select i.* from public.lab_invoices i join v on v.id = i.visit_id
  ),
  pay as (
    select p.*, (p.received_at at time zone 'Asia/Kolkata')::date as day
    from public.lab_payments p
    where (p.received_at at time zone 'Asia/Kolkata')::date between p_from and p_to
  ),
  first_seen as (
    select coalesce(patient_id::text, mobile || ':' || lower(patient_name), 'visit:' || id::text) as who, min(visit_date) as first_day
    from public.lab_visits where status <> 'cancelled'
    group by 1
  )
  select jsonb_build_object(
    'visits', (select count(*) from v),
    'patients', (select count(distinct coalesce(patient_id::text, mobile || ':' || lower(patient_name), 'visit:' || id::text)) from v),
    'new_patients', (select count(*) from first_seen where first_day between p_from and p_to),
    'tests', (select count(*) from vt),
    'urgent', (select count(*) from v where priority = 'urgent'),
    'home', (select count(*) from v where sample_source = 'home'),
    'published', (select count(*) from v where status = 'published'),
    'billed', (select coalesce(sum(total_inr), 0) from inv),
    'discount', (select coalesce(sum(discount_inr), 0) from inv),
    'collected', (select coalesce(sum(amount_inr), 0) from pay),
    'dues', (
      select coalesce(sum(i.total_inr - coalesce((select sum(p.amount_inr) from public.lab_payments p where p.invoice_id = i.id), 0)), 0)
      from inv i
    ),
    'tat_hours', (
      select round(avg(extract(epoch from (published_at - created_at)) / 3600)::numeric, 1)
      from v where published_at is not null
    ),
    'by_day', (
      select coalesce(jsonb_agg(d order by d->>'day'), '[]'::jsonb) from (
        select jsonb_build_object('day', g.day, 'visits', coalesce(x.visits, 0), 'collected', coalesce(y.amount, 0)) as d
        from generate_series(p_from, p_to, interval '1 day') as g(day)
        left join (select visit_date, count(*) as visits from v group by visit_date) x on x.visit_date = g.day::date
        left join (select day, sum(amount_inr) as amount from pay group by day) y on y.day = g.day::date
      ) s
    ),
    'top_tests', (
      select coalesce(jsonb_agg(t order by (t->>'count')::int desc), '[]'::jsonb) from (
        select jsonb_build_object('name', test_name, 'count', count(*), 'revenue', sum(price_inr)) as t
        from vt group by test_name order by count(*) desc limit 15
      ) s
    ),
    'by_doctor', (
      select coalesce(jsonb_agg(t order by (t->>'visits')::int desc), '[]'::jsonb) from (
        select jsonb_build_object(
                 'name', coalesce(nullif(v.doctor_name, ''), 'Self'),
                 'visits', count(distinct v.id),
                 'billed', coalesce(sum(distinct_inv.total_inr), 0)) as t
        from v
        left join lateral (select i.total_inr from public.lab_invoices i where i.visit_id = v.id) distinct_inv on true
        group by coalesce(nullif(v.doctor_name, ''), 'Self')
        order by count(distinct v.id) desc limit 15
      ) s
    ),
    'by_mode', (
      select coalesce(jsonb_object_agg(mode, amount), '{}'::jsonb)
      from (select mode, sum(amount_inr) as amount from pay group by mode) s
    ),
    'by_department', (
      select coalesce(jsonb_agg(t order by (t->>'count')::int desc), '[]'::jsonb) from (
        select jsonb_build_object('name', coalesce(pn.department, pm.department, 'General'), 'count', count(distinct r.visit_test_id)) as t
        from public.lab_results r
        join vt on vt.id = r.visit_test_id
        left join public.lab_panels pn on pn.id = r.panel_id
        left join public.lab_parameters pm on pm.id = r.parameter_id
        group by coalesce(pn.department, pm.department, 'General')
      ) s
    )
  ) into result;
  return result;
end;
$$;
revoke execute on function public.lab_insights(date, date) from public, anon;
grant execute on function public.lab_insights(date, date) to authenticated;

-- ---------------------------------------------------------------------------
-- Triggers and row security
-- ---------------------------------------------------------------------------
drop trigger if exists lab_inventory_items_touch on public.lab_inventory_items;
create trigger lab_inventory_items_touch before update on public.lab_inventory_items
  for each row execute function public.nova_touch_updated_at();
drop trigger if exists lab_inventory_orders_touch on public.lab_inventory_orders;
create trigger lab_inventory_orders_touch before update on public.lab_inventory_orders
  for each row execute function public.nova_touch_updated_at();

do $$
declare t text;
begin
  foreach t in array array['lab_inventory_items', 'lab_inventory_rules', 'lab_inventory_receipts', 'lab_inventory_adjustments', 'lab_inventory_orders'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', 'staff only', t);
    execute format(
      'create policy %I on public.%I for all to authenticated using (public.is_staff_or_admin()) with check (public.is_staff_or_admin())',
      'staff only', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end;
$$;

revoke all on public.lab_inventory_daily_usage from anon;
revoke all on public.lab_inventory_stock from anon;
grant select on public.lab_inventory_daily_usage to authenticated;
grant select on public.lab_inventory_stock to authenticated;

commit;
