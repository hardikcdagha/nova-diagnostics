-- Age is optional on a new order.
--
-- lab_visits required at least one of age_years / age_months / age_days. The
-- order form no longer insists on an age, so the rule is dropped. When no age
-- is given the app uses adult normal ranges, and labels, reports and bills
-- leave the age blank. No data changes.

alter table public.lab_visits drop constraint if exists lab_visit_has_age;
