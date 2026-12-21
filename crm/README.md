# Nova CRM

The CRM runs at https://crm.novadiagnosticslab.com on its own Cloudflare Worker. Staff use the same password as the lab site with a separate session. The CRM checks the active staff record on login and every minute. Database policies enforce access independently. All active staff share the Nova workspace. Owner names are work assignments, not access controls.

## Daily use

- Open **Nova operations** for bookings, prescriptions, the patient register, billing, registration, results, report delivery, inventory and staff management. These screens reuse Nova’s forms, business rules and live records inside the CRM layout. The main portal is deployed separately. Opening a new request can mark it Viewed. Confirming a registration creates a real lab number.
- Open an enquiry and choose Leads to copy its contact fields into a linked draft. Saving a lead as Converted creates a linked contact if none exists. Open a patient or doctor for linked visits and follow a visit to its bill and payments.
- Set the due date and reminder time on tasks. The team bell checks the earliest 200 open scheduled items every minute while visible. When a dated repeating task is completed a new task is created for the next period. Administrators can configure stage transitions to create linked tasks under Automations.
- Drag deals between stages on desktop or edit their status on mobile. Enter a probability from 0 to 100 for forecasting. Analytics uses Indian calendar days, invoice creation dates and payment receipt dates.
- **Service plans** use manual billing. An active plan needs a customer, a positive amount, a period and a billing date. Drafting the next invoice advances the date. Open the draft from related activity to review and issue it. Record actual receipts on issued invoices. This does not charge a card, send an invoice, or change lab bills. Quotations and invoice prints use the last saved values.
- Save a Documents record and reopen it to add a PDF, JPEG or PNG version up to 2 MiB. Staff can download prior versions. Keep clinical reports in Nova’s report system.
- Search returns up to five matches per module. Lists page by 40 and admin CSV exports cover the current page. Linked histories show up to 50 per source and 30 stage events.

## Communication

For a one-off email, create a Communications draft with channel Email, subject as the title, email address and body. Reopen it and review before sending. The AI draft tool uses a fixed topic and sends no CRM record text to the model. Replace all placeholders manually. A provider acceptance is not delivery confirmation. If delivery is uncertain, check the provider before retrying.

For campaigns set Audience to the exact contact segment and Channel to Email. Each active contact needs a linked Contact preferences record with purpose Marketing, channel Email, matching email, evidence and a Granted decision. A manager approves the campaign and prepares drafts. Each eligible contact gets at most one draft per campaign. An administrator reviews and sends individually. The database checks the latest decision again before reserving each draft. Changing a preference does not grant report access. Report WhatsApp delivery uses Nova’s existing function. No unattended campaign or social-inbox service is configured.

Patient support runs at https://crm.novadiagnosticslab.com/portal/ with a separate patient login. Signed-in customers can see linked bookings and balances, change eligible appointments and submit service questions. Staff publish customer-visible responses under **Customer requests**. Reports remain in the main patient portal.

## Build and tests

Use Node 22 or newer from the repository root. Install dependencies with `npm ci` and `npm ci --prefix crm/tests`. Run `node crm/build.mjs` to stage Nova’s letterhead and export the site. Serve locally with `python3 -m http.server 8828 --bind 127.0.0.1 --directory crm/out`. The static server does not run the Worker. Public config defaults to production. Use an isolated project for manual write tests.

- `node crm/tests/database.mjs` runs the migrations against synthetic PostgreSQL fixtures in memory.
- `node crm/tests/worker.mjs` checks request routing, authentication, permissions, AI data boundaries and the email relay with simulated services.
- `node crm/tests/browser.mjs` uses installed Chrome. It substitutes synthetic Supabase, AI and messaging responses. An optional first argument selects the site URL. It checks authentication, CRM record creation, three queue workflows, operations navigation, portal cancellation, customer replies and mobile navigation.
- `node crm/tests/public.mjs` checks the deployed login gates, anonymous API denials and Worker authentication without signing in. The registration fixture in the browser suite runs only on 127.0.0.1 with an intercepted registration RPC.
- `npm run build` separately builds the main Nova site and checks navigation.
- `npx wrangler deploy --config crm/wrangler.jsonc` deploys only the CRM. The four December 21 CRM migrations are recorded in Nova’s database. The main site workflow does not apply migrations.

## Other businesses and limits

Each deployment uses one business identity. A trusted operator provisions crm_workspaces and crm_members. Match NEXT_PUBLIC_CRM_ORG, NEXT_PUBLIC_CRM_NAME, NEXT_PUBLIC_CRM_CURRENCY, NEXT_PUBLIC_CRM_ZONE and NEXT_PUBLIC_CRM_INDUSTRY to the workspace. Industry templates include healthcare, dental, it, property, retail and general. Use a separate configuration, Worker and domain per business. The included Worker, database dependencies, operations and portal are Nova-specific. Other industries have starter forms. Self-service SaaS provisioning, automatic online charges, social and SMS integrations, autonomous campaigns, unrestricted AI analysis and granular per-record roles are outside this release.
