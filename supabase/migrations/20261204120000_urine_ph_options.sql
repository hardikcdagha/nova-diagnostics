-- Urine routine: Reaction (pH) becomes a picklist (Acidic / Alkaline) with no
-- reference range.
--
-- The lab reads urine pH off the strip as acidic or alkaline, so the free-text
-- number box (which warned "Saved as text, not a number" for "Acidic") and the
-- 4.6 - 8.0 range no longer fit. Two updates, both keyed on code U_PH:
--   1. lab_parameters: result_type 'option' with options {Acidic, Alkaline},
--      like Colour, Appearance and Protein.
--   2. lab_reference_ranges: the pH range row(s) are blanked (no low/high,
--      critical limits, display text or normal values) instead of deleted, so
--      the Reference column is empty and Acidic/Alkaline are never flagged.
-- No row is deleted and no result is changed: results already saved as
-- "Acidic" keep showing as Acidic, and results saved earlier keep the
-- reference text they were saved with. Safe to run more than once.

begin;

update public.lab_parameters
set result_type = 'option',
    options     = array['Acidic', 'Alkaline'],
    updated_at  = now()
where code = 'U_PH'
  and (result_type is distinct from 'option' or options is distinct from array['Acidic', 'Alkaline']);

update public.lab_reference_ranges r
set low           = null,
    high          = null,
    critical_low  = null,
    critical_high = null,
    display_text  = null,
    normal_values = '{}'
from public.lab_parameters p
where r.parameter_id = p.id
  and p.code = 'U_PH'
  and (r.low is not null or r.high is not null or r.critical_low is not null or r.critical_high is not null
       or r.display_text is not null or cardinality(r.normal_values) > 0);

commit;
