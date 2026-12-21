# Nova CRM

The standalone Next.js export at https://crm.novadiagnosticslab.com has a separate Cloudflare Worker and session. The staff portal and patient site keep their existing deployment. Use a current Nova staff email and password. All active staff share the Nova workspace. Record ownership is a work assignment, not an access boundary.

## Common workflows

- Open Enquiries, select an enquiry and choose Leads to copy its contact fields into a linked draft. Confirming an enquiry status writes to Nova. Mark a lead Converted to create a linked contact if none exists.
- Open Patients or Referring doctors and select a record to inspect linked visits. Select a visit for its bills and a bill for its payments. The booking, lab and prescription views are read-only. Clinical results, report files and prescription files stay outside the CRM.
- Open a record and add a linked task. Set its due date and reminder time in local business time. The bell checks team reminders every minute while visible. It examines the earliest 200 scheduled open items. Tasks can also be created when a CRM stage changes through an administrator's Automations settings.
- Drag deals between stages on desktop or edit the status on mobile. Enter a probability from 0 to 100 for the forecast. Analytics uses Indian calendar days. Billing totals use invoice creation dates and receipts use payment dates.
- Quotation and invoice printing uses the last saved CRM values. These are independent of lab invoices. Amounts are entered manually. Communications and campaign records are for internal planning and logging. No messages are delivered. Contact preferences do not grant report access.
- Global search returns up to five matches per module. Module lists page by 40 and admin CSV exports cover the current page. Related histories show the latest 50 per source and 30 stage events.

## Development

Run from the repository root with Node 22 or later. Install dependencies with `npm ci`. Run `node_modules/.bin/next build crm` and serve with `python3 -m http.server 8828 --bind 127.0.0.1 --directory crm/out`. Public config defaults to production. Use synthetic data and an isolated database for manual write tests.

Run `npm ci --prefix crm/tests`, then `node crm/tests/database.mjs` for in-memory PostgreSQL coverage. Run `node crm/tests/browser.mjs` with Chrome installed and the static server running. Browser checks replace Supabase responses with fixtures. The optional first argument overrides the site URL.

The two December 21 CRM migrations match Nova's production history. Deploy the CRM separately with `npx wrangler deploy --config crm/wrangler.jsonc` after building. The root deployment workflow only deploys the main site.

## Other businesses

Each deployment selects one organization at build time. A trusted operator provisions crm_workspaces and crm_members. Match NEXT_PUBLIC_CRM_ORG, NEXT_PUBLIC_CRM_NAME, NEXT_PUBLIC_CRM_CURRENCY, NEXT_PUBLIC_CRM_ZONE and NEXT_PUBLIC_CRM_INDUSTRY to the workspace. Industry templates include healthcare, dental, it, property, retail and general. Use a separate deployment name and domain per business. Only the nova slug enables Nova data feeds. Other industry templates are starter record forms. There is no self-service provisioning, subscription billing or organization switcher.

## Pending capabilities

Provider connections, AI assistance, automated campaign delivery, client self-service, file storage and versioning, payment processing, advanced approval workflows, fine-grained CRM roles and full bidirectional scheduling remain outstanding. The Nova-specific SQL functions reference the existing Nova schema.
