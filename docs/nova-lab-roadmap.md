# Nova Lab roadmap (29 Nov 2026)

Built from what leading labs and lab software offer today: Quest, Labcorp,
LifeLabs and Dynacare in North America; Sonic and Healius in Australia;
SYNLAB and Thriva in Europe; Dr Lal PathLabs, Metropolis, Orange Health,
Healthians, Redcliffe and Tata 1mg in India; and lab software such as
CrelioHealth, Labsmart, Clinisys and Epic Beaker.

## Built so far (on branch feat/v10-phase1, not yet live)

| Area | What exists |
| --- | --- |
| Website | New homepage with search, pincode check, browse by concern, most-booked; 5-step booking with slots and fasting advice |
| Patient account | Reports, profile and mobile, change email, optional password, sign-in code, sign out everywhere, data download, deletion request |
| Registration and billing | One screen: patient lookup by mobile, age in Y/M/D, doctor, centre, tests by code, price lists, discount with reason, on-account billing, payment modes, receipt |
| Results | Normal range picked by age and sex, H/L and critical flags, calculated values, comments, pathologist-only verification, full change history |
| Reports | Letterhead PDF with grouped results and flags, draft watermark, publish to patient account plus WhatsApp link |
| Test master | Parameters, ranges, picklists, formulas, panels, billable tests, price lists, doctors, centres |
| Inventory | Pack size, QC allowance, automatic usage from results, receive with lot and expiry, orders, wastage, physical count, days left, yearly need, alerts |
| Insights | Patients, new patients, tests, billed, collected, dues, report time, daily chart, top tests, doctors, payment modes, reagent use, CSV download |

## Next, in order of value

1. **Smart report in the patient account** (Quest, Dr Lal). Results on screen
   with a range bar, a high/low badge and a trend chart across visits, plus a
   cumulative report PDF. The data is already in `lab_results`. It needs a
   patient read policy limited to their own published visits.
2. **Report status on WhatsApp** (Metropolis, Orange Health). "Sample
   collected", "In analysis", "Report ready" messages with the secure link.
   Needs a WhatsApp Business API provider and owner approval of the message templates.
3. **Delta check and critical alerts** (CrelioHealth, Clinisys). Flag a result
   that differs sharply from the patient's last value, and ask for a call to the
   doctor when a value is critical. Also record who was told and when.
4. **Barcode labels and department worksheets.** Print tube labels at
   registration and scan them at the bench. Worksheets per department.
   EzyReport already does labels and worksheets, so this is required.
5. **Quality control** (CrelioHealth, Clinisys). QC lots, daily QC entry,
   Westgard rules, Levey-Jennings charts, and QC material counted as stock.
6. **Daily close and doctor statements.** End-of-day cash by counter and
   mode, referral statements per doctor per month, dues follow-up list.
7. **Referring doctor portal** (CrelioHealth, Sonic Dx). Doctors sign in to see
   their patients' reports and trends.
8. **Collection centres and B2B** (CrelioHealth). Centre logins, their own rate
   cards, monthly invoices, stock transfers from the main lab.
9. **Histopathology and culture formats.** Gross, microscopy, impression and
   addendum; organism and antibiotic sensitivity tables.
10. **Phlebotomist app** (CrelioHealth, Orange Health). Today's home visits,
    route, payment collection, a patient tracking link, and samples arriving
    already registered.
11. **ABHA / ABDM health locker.** Push reports to the patient's ABHA with
    consent. It needs registration in the ABDM sandbox and could set Nova apart locally.
12. **"Explain my report" assistant** (Quest AI Companion, March 2026).
    Plain-language explanations in English, Hindi and Marathi, with questions
    to ask the doctor. Educational only, with clear limits, and the
    pathologist must approve the wording first.
13. **Analyser interface.** Results flow from the CBC and biochemistry machines
    into result entry (as EzyReport's histogram images suggest it does today).
    Needs each machine's model and its interface manual (ASTM/HL7).
14. **EzyReport history import.** Old patients and results, once Opel Software
    shares the database password or an export.

## Where the data lives

Asked for: main data held on the Windows 11 PC at home, with the clinic using
everything through the browser and storing nothing on its own computers.

The clinic part is already true: everything is web-based, and nothing is
installed or stored at the clinic.

Recommendation: **keep the live database in Supabase (cloud) and make the
Windows 11 PC the backup and analytics machine**, not the live server. Reasons:

- **Uptime.** If the home PC loses power, internet or reboots for Windows
  Update, the lab cannot register patients or release reports.
- **Security.** Patient health data falls under the DPDP Act. A home PC
  reachable from the internet needs firewalling, patching, encryption and
  monitoring that Supabase already provides.
- **Backups.** A single home disk is a single point of failure.

What the Windows 11 PC should do:

1. **Nightly encrypted backup** of the whole database and report PDFs
   (scheduled `pg_dump` plus a storage sync), kept for 90 days. The lab owns a
   full copy at all times.
2. **Run Grayeagle analytics** from a read-only copy.
3. **Optional later:** if a fully self-hosted setup is still wanted, run
   self-hosted Supabase in Docker on that PC, exposed only through Cloudflare
   Tunnel, with a UPS and a cloud backup. This is a deliberate, separate project.

## Decisions needed from the owner

- Who verifies reports (today: staff with the admin role).
- Real prices, current normal ranges, home-collection pincodes and time slots.
- WhatsApp Business provider for status messages.
- Hosting: confirm cloud database plus home backup, or plan self-hosting.
