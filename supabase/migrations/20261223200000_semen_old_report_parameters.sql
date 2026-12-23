-- Semen analysis: the same 20 lines, wording, order and headings as the lab's
-- EzyReports "Semen routine" report.
--
-- Nova's tables now live in the clinic schema of the shared project, so the
-- names below are written for that schema, not public.
--
-- Seven lines are kept and reworded (same measurement), 13 are new. Progressive,
-- Non-progressive, Immotile, Normal forms and Red blood cells leave the panel;
-- those parameters stay in the catalogue. Prices, reference ranges and results
-- are not touched. Safe to run twice.

begin;
set local search_path = clinic_c6bec7afdaee34496b9437b;

create temp table semen_lines on commit drop as
select * from (values
  ( 1, 'SEM_VOL',    'Semen quantity in c.c.',                  'numeric', 'mL',         1, '{}'::text[],                 'Physical Examination'),
  ( 2, 'SEM_COLOUR', 'Colour',                                  'text',    null,         0, '{}',                         null),
  ( 3, 'SEM_PH',     'pH',                                      'numeric', '',           1, '{}',                         null),
  ( 4, 'SEM_VISC',   'Viscosity',                               'option',  null,         0, '{Normal,Increased}',         null),
  ( 5, 'SEM_LIQ',    'Liquifaction (in mins)',                  'text',    null,         0, '{}',                         null),
  ( 6, 'SEM_CONC',   'Total Sperm count (million/cu. mm.)',     'numeric', 'million/mL', 0, '{}',                         'Semen Microscopy'),
  ( 7, 'SEM_WHOLE',  'Count in whole specimen',                 'numeric', 'million',    0, '{}',                         null),
  ( 8, 'SEM_TMOT',   'Motile Sperms (% of Total sperms)',       'numeric', '%',          0, '{}',                         null),
  ( 9, 'SEM_MOT0',   'Motility (On collection)',                'numeric', '%',          0, '{}',                         null),
  (10, 'SEM_MOT4',   'Motility (at 4 hours)',                   'numeric', '%',          0, '{}',                         null),
  (11, 'SEM_GRADE',  'Grade of motility',                       'option',  null,         0, '{IV,III,II,I}',              null),
  (12, 'SEM_HEAD',   'Abnormal Head (%)',                       'numeric', null,         0, '{}',                         'Morphological Abnormalities'),
  (13, 'SEM_MID',    'Abnormal Mid-piece (%)',                  'numeric', null,         0, '{}',                         null),
  (14, 'SEM_TAIL',   'Abnormal Tail (%)',                       'numeric', null,         0, '{}',                         null),
  (15, 'SEM_MIXED',  'Mixed Defects (%)',                       'numeric', null,         0, '{}',                         null),
  (16, 'SEM_ABN',    'Total Percentage of abnormal sperms (%)', 'numeric', null,         0, '{}',                         null),
  (17, 'SEM_IMM',    'Immature Spermatozoa (per hpf)',          'text',    null,         0, '{}',                         null),
  (18, 'SEM_PUS',    'Pus Cells',                               'text',    null,         0, '{}',                         null),
  (19, 'SEM_MACRO',  'Macrophages per h.p.f.',                  'text',    null,         0, '{}',                         null),
  (20, 'SEM_FRUCT',  'Fructose',                                'option',  null,         0, '{Present,Absent}',           null)
) as v(position, code, name, result_type, unit, decimals, options, subheading);

update lab_parameters p
   set name = l.name, result_type = l.result_type, unit = l.unit, decimals = l.decimals,
       options = l.options, is_active = true, sort_order = 223 + l.position
  from semen_lines l
 where p.code = l.code;

insert into lab_parameters (code, name, department, result_type, unit, decimals, options, is_active, sort_order)
select l.code, l.name, 'Clinical pathology', l.result_type, l.unit, l.decimals, l.options, true, 223 + l.position
  from semen_lines l
 where not exists (select 1 from lab_parameters p where p.code = l.code);

delete from lab_panel_parameters
 where panel_id = (select id from lab_panels where code = 'SEMEN');

insert into lab_panel_parameters (panel_id, parameter_id, position, subheading)
select (select id from lab_panels where code = 'SEMEN'), p.id, l.position, l.subheading
  from semen_lines l
  join lab_parameters p on p.code = l.code;

do $$
begin
  if (select count(*) from lab_panel_parameters pp join lab_panels pn on pn.id = pp.panel_id where pn.code = 'SEMEN') <> 20 then
    raise exception 'The semen panel does not have its 20 lines; nothing was changed.';
  end if;
end $$;

commit;
