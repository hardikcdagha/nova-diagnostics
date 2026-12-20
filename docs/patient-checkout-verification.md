# Patient checkout verification

Local release candidate for the 20 December 2026 patient audit. The public site and production database have not been changed by this work.

## Test environment

The exported Next.js application ran in headless Chromium and WebKit. The tests used synthetic sessions, isolated PostgreSQL 16 databases and local browser request interception. The browser adapter sent cart and appointment calls to the SQL functions, simulated authentication and file storage, and supplied test fixtures for account and staff data. No live booking, lab order, payment, upload, report or outbound message was created.

| Audit case | Local result |
| --- | --- |
| 1. Discovery | Corrected a transposed-letter search with a suggestion. Added a test from its detail page and returned to the retained filter. Compared two packages. |
| 2. Persistence | Restored CBC and Thyroid Profile after refresh and after visiting Manage family. Confirmed cross-tab updates and explicit guest cart merge. Guest browser cart storage held a random UUID. |
| 3. Me | Edited a profile name, reloaded it and checked prefill from name, mobile, DOB, sex and sign-in email. A deliberately delayed response preserved edits made while loading. |
| 4. Family | Switched from Me to a saved member, then someone new and back to Me. Checked that the previous patient's mobile, age, name and email were cleared as appropriate. The appointment contact and report delivery permission are separate. |
| 5. Lab | One staff-published test window yielded a confirmed reference. The patient and staff views agreed on the time, ₹750 subtotal, ₹37.50 discount and ₹712.50 due. |
| 6. Home | Blocked an uncovered PIN. Switching from the lab required a new selection. The route assignment, confirmed time, reference and ₹750 due agreed across patient and staff views. |
| 7. Exceptions | Full Body Checkup created an enquiry. Staff proposed tests and the patient accepted them into the cart. A synthetic prescription produced its own review reference. Thyroid Profile with TSH required removal or acknowledgment. No eligible window led to a labelled time request. |
| 8. Contention | Two separate database sessions raced for one place. Only one succeeded. Retrying the winning key returned the same reference. A deliberately lost browser response recovered the committed appointment. |
| 9. Changes and payment | Rescheduled and cancelled from My bookings. A failed replacement retained the original. Tested released capacity, cutoff enforcement, duplicate registration rejection and private balance display logic with a synthetic invoice and payment. Actual payment collection, receipt issuance and printer hardware remain unverified. |
| 10. Access and layout | Checked session sign-out, owner isolation, reduced-motion cart behavior and overflow on nine routes at seven widths from 320 to 1366 CSS pixels. Checked the separate homepage header in isolation. Physical iPhone keyboards, screen readers, pinch zoom and a complete live sign-in cycle remain unverified. |

## Repeatable checks

- `npm run build` builds the website and homepage navigation asset and validates exported links.
- `node scripts/check-online-booking.mjs` checks pricing and email recipient handling with a fake mail provider.
- `node scripts/check-patient-checkout.mjs` creates and removes its own isolated PostgreSQL container. It uses the actual pricing and checkout migrations with a reduced surrounding schema. Docker and a PostgreSQL 16 Alpine image are required.

## Release and staff setup

1. Before release, verify the existing booking tables and grants, back up the database, and apply the new patient checkout migration. Existing accounts use verified session identity. No patient is assigned by matching a report, email or phone.
2. Release the updated appointment email function alongside the public and staff app. The homepage build imports the app's same-origin `/patient-navigation.js`. Publish the homepage only after this file is available. This header change is independent of the 3D renderer.
3. Under **Test bookings → Manage appointment slots**, publish each staffed date, time, capacity, permitted test list and change cutoff. For home collections, assign a collector and covered PINs. Each confirmed patient consumes one place. Existing windows close to new bookings at least 90 minutes before their scheduled start. Closing a slot leaves its existing appointments intact.
4. No production capacity was invented. Without a matching published slot, a patient can submit a preferred-time request. Only a committed reservation displays **Booking confirmed**. Online changes require the booking account. Guests receive a reference and can contact Nova.
5. Validate real availability, physical devices, notification delivery and end-to-end staff fulfilment in a controlled environment before relying on them operationally. Payment remains in the existing staff billing system.
