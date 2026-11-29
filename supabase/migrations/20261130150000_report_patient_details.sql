-- Age, birthdate and address on uploaded reports.
--
-- Like gender (20261130140000), these have to live on the report when a
-- patient's report is filed under a relative's record (one record per
-- mobile). Lets Patients > Edit details keep them for every patient.
-- Additive: three nullable columns.

alter table public.reports
  add column if not exists patient_age smallint check (patient_age is null or patient_age between 0 and 130),
  add column if not exists patient_dob date check (patient_dob is null or patient_dob between date '1900-01-01' and current_date + 1),
  add column if not exists patient_address text;
