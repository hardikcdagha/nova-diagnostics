# Database migrations

SQL files here are applied by hand to the production project (`ciljgpxxlbowiicopmdk`)
by whoever holds Supabase CLI access. The website does not apply them.

## 20261129120000_v10_phase1_accounts_bookings_catalogue.sql

Additive only: new tables, new nullable columns, new policies. No existing row,
column or policy is changed or removed. Safe to run more than once.

| Adds | What for | Who can read | Who can write |
| --- | --- | --- | --- |
| `catalogue_items` | Tests and packages with owner-confirmed prices (`price_inr` stays empty until confirmed) | Everyone, active items only; staff see all | Staff |
| `service_areas` | Pincodes served for home collection | Everyone, active only; staff see all | Staff |
| `collection_windows` | Collection time windows, weekdays and capacity | Everyone, active only; staff see all | Staff |
| `family_members` | People a patient books and keeps reports for | The account owner; staff | The account owner |
| `home_collection_requests` + 7 columns | Link a booking to the patient's account and family member; pincode, age, sex, items, source | Existing staff rules unchanged; a signed-in patient sees only bookings made from their own account | Existing public insert unchanged |

A trigger (`nova_guard_booking_link`) makes sure a booking can only ever be
linked to the caller's own account and family members. Visitors who are not
signed in always create unlinked bookings, whatever they send.

### Apply

```bash
supabase link --project-ref ciljgpxxlbowiicopmdk
supabase db push
```

Or paste the file into the SQL editor and run it once. It depends on the
existing `public.is_staff_or_admin()` function and `public.home_collection_requests`
table.

### Verified locally (Postgres 16 in Docker, 29 Nov 2026)

With stand-ins for `auth.uid()`, `auth.role()`, `is_staff_or_admin()` and an
existing public insert policy:

- Applies cleanly, and a second run changes nothing.
- The existing booking row is untouched.
- Visitors see active catalogue items only and cannot write to it.
- A visitor's booking that claims someone's account is stored unlinked.
- Bad pincodes are rejected.
- Patient A sees only their own family members and bookings.
- Patient B cannot see A's rows, add family to A, link a booking to A, or use A's family member ID.
- Staff see everything.

### After applying

1. Tell the developer, so the booking flow starts saving pincode, age, sex and
   items into the new columns (it holds back until then so inserts don't fail).
2. Fill `service_areas` and `collection_windows` only with values the owner
   has confirmed. The website's current list is in `src/config/site.ts` and is
   marked unconfirmed.
3. Fill `catalogue_items.price_inr` only with owner-confirmed prices.

## Supabase Auth settings for the patient account (dashboard, not SQL)

- **Sign-in code in the email.** Authentication, Email Templates, "Magic Link":
  add `{{ .Token }}` to the template so the email shows a 6-digit code as well
  as the link. The sign-in page already accepts the code.
- **Password sign-in.** Authentication, Providers, Email: keep the provider on.
  Patients can set an optional password from Profile and security.
- **Secure password change.** If it is on, the profile page emails a code
  before saving a new password. That works with either setting.
- **Redirect URLs.** `https://novadiagnosticslab.com/**` is already allowed;
  email-change confirmations return through `/auth/callback/`.

## 20261129140000_nova_lab_core.sql (Nova Lab, the lab's own reporting system)

Additive: new `lab_*` tables, functions and one view. Nothing existing changes.
Apply after the phase 1 file. Depends on `is_staff_or_admin()`, `staff_users`,
`patients`, `reports` and `home_collection_requests`.

- **Test master:** parameters with normal ranges by sex and age (in days, so
  newborn to adult), panels, billable tests made of panels and parameters,
  price lists, referring doctors, collection centres.
- **Daily work:** visits with daily lab numbers (`YYMMDD-001`), ordered tests,
  one result row per parameter, result change history.
- **Money:** bills (`BYYMM-0001`) with discount and on-account billing, and a
  payments ledger (refunds are negative rows; nothing can be edited or deleted).
- `lab_register_visit(jsonb)` saves visit, tests, result rows, bill and first
  payment in one transaction, and links or creates the `patients` record.
- Staff only on every table. Only staff with role `admin` in `staff_users`
  (the pathologists) can verify results or change a verified result. Verified
  results can't be deleted.

Verified locally on Postgres 16 (29 Nov 2026): applies cleanly and re-runs
safely; visitors and patients are blocked; numbering counts up; a technician
can't verify, change or delete verified results, a pathologist can, and every
change is in `lab_result_history`; payments are append-only; balances are
correct; registration either saves fully or not at all (no lab number used).

**Check before applying:** confirm which staff accounts should verify reports.
Today that is every `staff_users` row with role `admin`.

## 20261129150000_nova_lab_inventory_insights.sql (inventory and insights)

Apply after the Nova Lab core file. Additive; staff only.

- `lab_inventory_items` (pack size, QC allowance %, reorder level, delivery
  days, count-usage-from date), `lab_inventory_rules` (which panel, parameter
  or billable test uses the item), `lab_inventory_receipts` (packs, lot,
  expiry, cost; opening stock too), `lab_inventory_adjustments` (wastage,
  expiry, count corrections), `lab_inventory_orders`.
- Views `lab_inventory_daily_usage` and `lab_inventory_stock`: usage is worked
  out from results actually entered, so nobody records consumption by hand.
- `lab_insights(from, to)`: patients, visits, tests, billed, collected, dues,
  report time, per-day, top tests, doctors, payment modes, departments.

Verified locally with 200 demo CBC visits: a 200-test packet with 10 packs
received shows 9 left (8.98 after logging 5 wasted); a visit with no results
entered is not counted; a 10% QC allowance turns 50 TSH runs into 55 units;
insights totals match; outsiders see nothing.

## 20261129160000_patient_smart_report.sql (smart report in the patient account)

Apply after the Nova Lab core file. Adds one function, `patient_lab_history()`.
The lab tables stay staff-only. The function returns, for the signed-in patient
only, verified results from visits that are published and linked to a ready
(not revoked) report whose `patient_email` matches their sign-in email, the same
rule the Reports list uses. No billing, notes or staff ids are returned.

Verified locally: a patient sees only their own results; revoked reports and
blank values are hidden; email matching ignores case; no email returns nothing;
patients still can't read the lab tables directly; visitors are refused.

## 20261129170000_nova_lab_qc_critical.sql (QC and critical-value calls)

Apply after the Nova Lab core file. Additive; staff only.

- `lab_critical_calls`: who was told about a critical result, how, and whether
  they read it back. Staff can add and read rows but not edit or delete them.
- `lab_qc_materials`, `lab_qc_targets` (mean and SD per parameter per lot),
  `lab_qc_runs` (value, Westgard outcome and rules, action note). QC values
  are locked once saved; only the action note can be added later; runs can't
  be deleted.

Verified locally: applies and re-runs cleanly; critical calls can't be edited
or deleted; SD must be above 0; a QC value can't be changed or deleted, but
its action note can be added; outsiders see nothing.

## 20261130120000_lab_visit_birthdate.sql (date of birth on orders)

Apply after the Nova Lab core file. Additive; staff only.

- Adds a nullable `date_of_birth` to `lab_visits` (1900 to today).
- Re-creates `lab_register_visit` with one change: it stores
  `p->>'date_of_birth'` when the order form sends it. Everything else in the
  function is unchanged.

Until it is applied, the order form still works: it works out the age from
the birthdate and saves the age; the birthdate itself isn't kept.

## 20261130140000_report_patient_sex.sql (gender on uploaded reports)

Additive; staff only.

- Adds a nullable `patient_sex` (female, male, other) to `reports`. A report
  can be filed under a relative's patient record (one record per mobile), so
  the gender has to live on the report itself.
- Fills it for the 92 reports whose name began with Mr, Mrs, Ms or Master
  before the 30 Nov 2026 name cleanup. Others stay blank for staff to set
  from Patients > Edit details.

The site works before it is applied; report gender just isn't shown or saved.

## 20261130150000_report_patient_details.sql (age, birthdate, address on reports)

Additive. Adds nullable `patient_age`, `patient_dob` and `patient_address` to
`reports`, so Patients > Edit details can keep them for patients whose reports
are filed under a relative's record. The site works before it is applied and
says which fields couldn't be saved.

## 20261130160000_admin_only_deletes.sql (only admins can delete)

Adds a before-delete trigger on `patients`, `reports`,
`home_collection_requests`, `prescription_requests` and `contact_enquiries`
that refuses the delete unless the signed-in user is an active staff user
with role 'admin'. Deletes with no signed-in user (owner, scripts) still work.
Check that every person in ADMIN_EMAILS (src/lib/staff.ts) has role 'admin'
in staff_users, or their delete buttons will be refused.

## 20261130170000_doctor_referral_fees.sql (referral fees and doctor payouts)

Additive; admins only.

- `lab_visits.referral_fee_inr`: the referring doctor's fee for the order,
  filled in at registration from the doctor's referral % (after discount) or
  typed by an admin. Kept on the order so rate changes don't alter the past.
- `lab_doctor_payouts`: payments to doctors (amount, date, mode, reference,
  note), part or full, any time. Only admins (staff_users role 'admin') can
  read or write it.

Before it is applied, Doctor payouts shows fees from each doctor's % but
can't record payments.

## 20261201100000_admin_delete_order.sql (admin delete order)

Admin-only `lab_delete_visit(visit_id)` removes an order with its tests,
results, bill, payments, critical calls and released reports in one
transaction. The verified-result and payment guards allow deletes only while
that function deletes the same order.

## 20261201120000_staff_user_management.sql (Users screen)

Additive. `staff_users` gains `full_name`, `email`, `invited_by`,
`invited_at`. Admin-only `staff_list_users()` (with sign-in status) and
`staff_update_user()` (role, name, remove / restore access). An admin can't
remove their own access or admin role, and the last admin always keeps
access. Invites are sent by the `manage-staff` Edge Function.


## 20261201140000_staff_doctor_role.sql (Doctor role)

Allows `doctor` in `staff_users.role` (works for a text column with a check
constraint or an enum) and lets `staff_update_user()` set it. The app shows
staff Workspace and Reports and Orders; doctors also Operations; admins
everything. Admin-only database rules still check `role = 'admin'`.
Redeploy `manage-staff` with it so invites accept the Doctor role.

## 20261201160000_lab_visit_age_optional.sql (age optional)

Drops `lab_visit_has_age`, so an order can be saved without an age. The app
uses adult normal ranges when no age is given and leaves the age blank on
labels, reports and bills.

## 20261201180000_staff_publish.sql (every role publishes)

Replaces `lab_results_guard()` so any active staff member (staff, doctor,
admin) can verify results and correct a released result; previously only
admins could. Stamps, history and the no-delete rule for verified results
are unchanged.

## 20261201200000_doctor_statements_access.sql (doctors see statements)

Adds `lab_is_doctor_or_admin()` and lets doctors (and admins) read
`lab_doctor_payouts`, so the Doctor statements page works for the Doctor
role. Recording, editing and removing payouts stays admin-only. Staff still
see nothing.

## 20261201220000_staff_operations_access.sql (staff see Operations)

Lets every active staff member read `lab_doctor_payouts`, so Doctor
statements shows the right balances now that Operations (Analytics,
Inventory, Doctor statements, Finance: day book) is open to the Staff role.
Recording, editing and removing payouts stays admin-only. Apply after
`20261201200000_doctor_statements_access.sql`.

## 20261201230000_staff_edit_doctor_payouts.sql (staff edit everything)

Every active staff member (staff, doctor, admin) can add, change and remove
payments to referring doctors in `lab_doctor_payouts`. Prices, the test
catalogue and referring doctors were already editable by all staff.
Permanent deletes and managing staff users stay admin-only. Apply after
`20261201220000_staff_operations_access.sql`.

## 20261201240000_staff_delete.sql (staff can delete)

Any active staff member (staff, doctor, admin) can permanently delete
patients, reports, website requests and lab orders, and remove report PDFs
from the private `reports` bucket. Replaces `require_admin_to_delete()` and
`lab_delete_visit()` with the same behaviour apart from the role check, and
adds one storage delete policy. Verified results and payments still can't be
deleted on their own. Managing staff users stays admin-only. No data changes.

## 20261205120000_doctor_test_rates.sql (a doctor's own cut on particular tests)

Adds `lab_doctor_test_rates`: one row per doctor and test with that doctor's
cut % (unique per doctor and test). Set in Referring doctors (click a doctor,
"Different cut for these tests"). The cut on a test is the doctor's % for
that test, else the test's own Referral %, else the doctor's usual %. The
patient's price is unchanged. Same access as `lab_doctors`: every active
staff member reads and edits; public and patients can't. Additive, no data
changes. Until it is applied, the app works exactly as before and the new
list in the doctor drawer says it needs this update.

## 20261206000000_doctor_test_rates_save.sql (save a doctor's test cuts in one step)

Adds `lab_set_doctor_test_rates(doctor, rates)`, which saves a doctor's whole
list of test cuts in one step: adds, changes and removes rows all or nothing,
so a failed save leaves the cuts as they were. Runs as the caller, so the
"staff only" rule on `lab_doctor_test_rates` still applies. One function, no
table or data changes. Apply after `20261205120000_doctor_test_rates.sql`.
Until it is applied, the doctor drawer saves the list row by row as before.

## 20261211120000_lab_number_format.sql (lab numbers like NV-00001)

New orders get a prefix and one running number that never restarts:
`NV-00001`, or the referrer's own prefix (`lab_doctors.lab_prefix`, set in
Referring doctors) counted separately, e.g. `SH-00001`. Adds that column (2 to
5 capital letters, unique, never NV) and `lab_next_lab_no(doctor_id)`, and
points `lab_register_visit()` at it. Orders already made keep their number;
bill numbers don't change. Apply only after the site version that reads the
new numbers is live. Until it is applied, numbers stay as they were and the
prefix box says it needs this update.

## 20261211180000_lab_number_edit.sql (staff can correct a lab number)

Clicking the lab number on an order lets staff change its digits.
`lab_change_lab_no(order, new number)` enforces the rules: same letters and
number of digits, at most 10 away, never a number already in use, and not once
the report is released. Changes are kept in `lab_no_changes` (staff read only).
`lab_next_lab_no()` now steps over numbers in use. Needs 20261211120000. Until
it is applied, trying to change a number says it needs this update.

## 20261213120000_shared_mobile_and_wbc_options.sql (shared mobiles; leucocyte picklist)

Family members can share a mobile: drops any unique rule on `patients.mobile` /
`normalized_mobile` (kept as plain indexes for lookups). Before this, New order
failed with "That code is already used" for a second person on the same number.
Stops without changing anything if a database function upserts patients by
mobile. Also turns CBC "Abnormalities of leucocytes" (`PS_WBC`) into a picklist:
Normal, Leucocytosis, Eosinophilia, Leucopenia, Neutrophilic leucocytosis.
Results already typed keep their wording. No rows are deleted.

## 20261213130000_smear_options.sql (erythrocyte and platelet smear picklists)

CBC "Abnormalities of erythrocytes" (`PS_RBC`) becomes a picklist: Normal,
Mild Hypochromia, Micro,hypo(+), Hypo(+). "Platelets on smear" (`PS_PLT`):
Adequate, Reduced. Results already typed keep their wording. No rows are
deleted.

## 20261213140000_widal_titres.sql (Widal choices)

The four Widal lines (`WID_TO`, `WID_TH`, `WID_AH`, `WID_BH`) are picked from
Nil, 1:60, 1:120, 1:240 instead of Nil, 1:20 … 1:640. Results already entered
keep their value. Normal ranges are unchanged. No rows are deleted.

## 20261220120000_lab_number_at_creation.sql (lab number on New order)

New order shows the lab number the order will get and lets staff choose another
free one. `lab_peek_lab_no()` reads the next number without using it up,
`lab_lab_no_problem()` says why a typed number can't be used, and
`lab_register_visit_as()` makes the order with it, both saved together or not
at all. The number it would have had stays free for the next order. Needs
20261211180000. Until it is applied, New order says the number is given when
you save, as before. No rows are changed.
