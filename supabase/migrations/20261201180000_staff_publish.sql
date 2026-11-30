-- Every staff role publishes reports directly.
--
-- Results could be signed off (verified) and changed after sign-off only by
-- admins (the pathologists); other staff had to "Send for review". The lab
-- has dropped the review step, so any active staff member (staff, doctor or
-- admin) may now verify results and correct a released result. Everything
-- else is unchanged: who entered and verified each result is stamped, every
-- change is kept in lab_result_history, and verified results still can't be
-- deleted. No data changes.

create or replace function public.lab_results_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if old.status = 'verified' and (
         new.value_text is distinct from old.value_text
      or new.value_num  is distinct from old.value_num
      or new.status     is distinct from old.status) then
      if not public.is_staff_or_admin() then
        raise exception 'Only lab staff can change a verified result' using errcode = '42501';
      end if;
    end if;
    if new.status = 'verified' and old.status is distinct from 'verified' then
      if not public.is_staff_or_admin() then
        raise exception 'Only lab staff can verify results' using errcode = '42501';
      end if;
      new.verified_by := auth.uid();
      new.verified_at := now();
    end if;
    if new.status <> 'verified' then
      new.verified_by := null;
      new.verified_at := null;
    end if;
    if new.value_text is distinct from old.value_text or new.value_num is distinct from old.value_num then
      new.entered_by := auth.uid();
      new.entered_at := now();
      insert into public.lab_result_history (result_id, old_value, new_value, old_status, new_status)
      values (old.id, coalesce(old.value_text, old.value_num::text), coalesce(new.value_text, new.value_num::text), old.status, new.status);
    elsif new.status is distinct from old.status then
      insert into public.lab_result_history (result_id, old_value, new_value, old_status, new_status)
      values (old.id, coalesce(old.value_text, old.value_num::text), coalesce(new.value_text, new.value_num::text), old.status, new.status);
    end if;
  elsif tg_op = 'INSERT' then
    if new.status = 'verified' then
      raise exception 'Results are verified after they are entered' using errcode = '42501';
    end if;
    if new.value_text is not null or new.value_num is not null then
      new.entered_by := auth.uid();
      new.entered_at := now();
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
