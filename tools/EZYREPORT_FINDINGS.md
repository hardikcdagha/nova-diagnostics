# EzyReport PRO: what the structure scan found (29 Nov 2026)

Source: `tools/ezyreport-structure-scan.ps1`, run on the lab PC. Only file names,
table names, column names and row counts were collected. No patient data.

## Where the data is

| File | Size | Opens? | What it is |
| --- | --- | --- | --- |
| `labpatiententry.mdb` | 130 MB | **Password protected** | Patients, lab numbers, results, billing. The main database. |
| `usermaster.mdb` | 0.4 MB | **Password protected** | Current test master: tests, parameters, normal ranges, prices. |
| `USERMASTER_OLD.mdb` | 1 MB, 2013 | Yes | Older copy of the test master. Shows the full structure (below). |
| `LABSETUP.MDB` | 0.15 MB, Nov 2025 | Yes | Settings: printers, file paths, header text. Also holds an email password in plain text. |
| `reportformat.mdb` | | Yes | 53 report layouts, each linked to a Crystal `.rpt` file. |
| `USERprint*.mdb`, `preview.mdb` | | Yes | Temporary print tables, all empty. They show what each printout contains. |
| `smsfiles.mdb` | | Yes | SMS queue sent through a GSM modem (COM port). |
| `backdbf1` to `backdbf5` | | | Five rotating backups of the three main databases. |

**Open question:** `labpatiententry.mdb` was last modified in **September 2017**,
but `LABSETUP.MDB` was modified in November 2025. EzyReport is probably writing
today's patients to another file. `LABSETUP.setup.ptfile` and `masterfile`
hold the real paths. `tools/ezyreport-find-live-data.ps1` reads those paths
and lists every `.mdb` on the PC by date.

## Test master (from USERMASTER_OLD.mdb)

- **testunitmaster, 1,018 parameters.** Name, department, data type, calculated
  relation (formula), up to 9 preset values for picklists, prefix, suffix, units,
  container, print name, interpretation and remarks text, print order, SMS name.
  Normal ranges are kept separately for newborn, infant, child 1 to 4, child 4 to 7,
  child 7 to 12, child, adult male and adult female. Fields for histogram image size.
- **testgroupmaster, 482 groups.** Up to 50 parameters per group (for example CBC),
  page-break flag, and which report layout to print with.
- **testprofilemaster, 106 profiles.** Up to 15 parameters plus 15 groups each.
- **testdata, 680 billable tests.** Short code, name, **30 price lists**,
  turnaround days, label code, sample needed, cut-off time, referral commission
  (5 levels), base price, accreditation flag, category, "common" flag.
- **branch, 12.** Collection centres, each mapped to a price list.
- **CONTAINERTYPES, 37** and **remarks, 29** preset remarks.

## Features the print tables reveal

- Patient registration by lab number: name, age (as text), sex, age group,
  address, referring doctor, email, delivery instructions, collection centre,
  outside sample, sampling date and time.
- Result printing in four styles: single parameter, group, profile and urgent.
  Prints low and high limits, an abnormal flag, headings, sub-headings, remarks
  and long remarks.
- CBC histograms (RBC, WBC, platelet) stored as images, so there is an analyser link.
- Histopathology report: specimen, gross, microscopy, impression, comments,
  addendum, provisional flag.
- Culture and sensitivity layouts.
- Department worksheets, sample container labels, a repeat log per department.
- Billing: total, concession, advance, balance, payment mode and details,
  "on account" credit to a debtor (corporate or panel), receipts with numbers,
  cash counter sessions per computer.
- Doctor reports: referral summary and detail with commission ("profit"),
  daily summary, monthly statistics by centre and debtor, test counts.
- Email and SMS sending of reports.
- Users and passwords (Ezy_Security.exe).

## Getting the data out

The two main databases use a Jet database password. Ask the vendor, Opel
Software, for the password or an export. The lab owns this data and the
licence runs to 6 February 2027. With read access, the plan is:

1. Copy the files (never open the live ones). Read them with the 32-bit Jet driver.
2. Map the old tables onto the new Nova reporting system's tables (patients,
   visits, orders, results, invoices, payments, test master).
3. Run the import as a one-off for history, then nightly until the switch-over.
4. Send de-identified daily totals to Grayeagle through the `analytics` views.
