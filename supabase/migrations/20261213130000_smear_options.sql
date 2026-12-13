-- CBC peripheral smear lines become picklists, like the leucocyte line in
-- 20261213120000:
--   "Abnormalities of erythrocytes" (PS_RBC): Normal, Mild Hypochromia,
--     Micro,hypo(+), Hypo(+)   ("Micro,hypo(+)" is one choice; the comma is part of it)
--   "Platelets on smear" (PS_PLT): Adequate, Reduced
-- Results already typed for these lines keep their wording. Safe to run twice.

update public.lab_parameters
   set result_type = 'option',
       options = array['Normal', 'Mild Hypochromia', 'Micro,hypo(+)', 'Hypo(+)']
 where code = 'PS_RBC'
   and result_type in ('text', 'option');

update public.lab_parameters
   set result_type = 'option',
       options = array['Adequate', 'Reduced']
 where code = 'PS_PLT'
   and result_type in ('text', 'option');
