# Nova CRM

The CRM runs at https://crm.novadiagnosticslab.com on its own Cloudflare Worker. Staff use the same password as the lab site with a separate session. The CRM checks the active staff record on login and every minute. Database policies enforce access independently. All active staff share the Nova workspace. Owner names are work assignments, not access controls.

## Daily use

- Use the left menu for CRM modules. On smaller screens, open the menu at the top left. **Filter menu** finds destinations. The search bar above the page finds CRM records or, in lab workflows, patients and orders.

- Open **Staff portal** in a separate tab for orders, results, report delivery and lab administration. The portal has its own session. CRM records retain direct links for actions such as managing a booking or restoring staff access. Opening a new request can mark it Viewed. Confirming a registration creates a real lab number.
- Open an enquiry and choose Leads to copy its contact fields into a linked draft. Saving a lead as Converted creates a linked contact if none exists. Open a patient or doctor for linked visits and follow a visit to its bill and payments.
- Set the due date and reminder time on tasks. The team bell checks the earliest 200 open scheduled items every minute while visible. When a dated repeating task is completed a new task is created for the next period. Administrators can configure stage transitions to create linked tasks under Automations.
- Drag deals between stages on desktop or edit their status on mobile. Enter a probability from 0 to 100 for forecasting. Analytics uses Indian calendar days, invoice creation dates and payment receipt dates.
- **Service plans** use manual billing. An active plan needs a customer, a positive amount, a period and a billing date. Drafting the next invoice advances the date. Open the draft from related activity to review and issue it. Record actual receipts on issued invoices. This does not charge a card, send an invoice, or change lab bills. Quotations and invoice prints use the last saved values.
- Save a Documents record and reopen it to add a PDF, JPEG or PNG version up to 2 MiB. Staff can download prior versions. Keep clinical reports in Nova’s report system.
- Search returns up to five matches per module. Lists page by 40 and admin CSV exports cover the current page. Linked histories show up to 50 per source and 30 stage events.

## Communication

For a one-off email, create a Communications draft with channel Email, subject as the title, email address and body. Reopen it and review before sending. The AI draft tool uses a fixed topic and sends no CRM record text to the model. Replace all placeholders manually. A provider acceptance is not delivery confirmation. If delivery is uncertain, check the provider before retrying.

For contact campaigns set Audience to the exact contact segment and Channel to Email. Each active contact needs a linked Contact preferences record with purpose Marketing, channel Email, matching email, evidence and a Granted decision. A manager approves the campaign and prepares drafts. Each eligible contact gets at most one draft per campaign. An administrator reviews and sends individually. The database checks the latest decision again before reserving each draft. Changing a preference does not grant report access. Report WhatsApp delivery uses Nova’s existing function. The contact workflow is separate from scheduled patient outreach.

### Patient campaigns

Active staff can open [Patient campaigns](https://crm.novadiagnosticslab.com/#Patient%20campaigns) to monitor both channels. The dashboard refreshes every 30 seconds and shows when the shared email quota was checked. The overview excludes message bodies, recipient identities and destinations. Open a campaign in the queue or history to see patient names, masked contact details, attempt times and outcomes. Active staff may retry a confirmed failure individually or confirm a retry of eligible failures matching their current search and status filter. A retry queues the original message for the original destination. Changes to consent, destination, campaign cancellation or owner authorization prevent delivery. The previous failure and staff action are retained and each attempt counts against the existing channel limits. Unknown outcomes require checking provider records before any separate resend. Sent means provider acceptance and does not establish delivery or reading. Only administrators can compose, reuse or cancel patient campaigns.

Sent counts reflect provider acceptance for patient campaigns attempted during the last 24 hours. Pending includes future scheduled recipients. The queue lists all active campaigns and the latest 100 completed or cancelled campaigns. Estimates use India time, the server clock, due dates, queue order, dispatch ticks and rolling limits. They assume continued provider capacity. An outage or exhausted provider reserve hides the estimated finish until sending can resume. The available allowance may be lower than unused daily attempts because of monthly limits and the email reserve.

Open a patient campaign for delivery receipts. Sent counts provider acceptances. Delivered, read, opened and bounced counts overlap with sent. The time shown for a receipt is the first observation by Nova. Missing receipts are inconclusive. Resend delivery means acceptance by the receiving mail server. Email opens measure image loads, which can be automated or blocked. Only new CRM campaign HTML emails include the per-attempt tracking image and notice. WhatsApp read status depends on shared receipts. Bounces and delivery failures after acceptance do not enable a duplicate retry.

The receipt scheduler checks for work every minute for up to 30 days after each send, independently of the send queue. It checks Resend and Evolution by individual outbound message ID. Checks slow down as messages age. The staff panel refreshes every 30 seconds. The receipt processor stores timestamps and outcomes, without copying provider message bodies. It does not change shared webhook or domain settings.

Administrators can create a campaign in the same view. Record patient permission in Patients → Related activity → Contact preferences. Use the exact destination, Granted, the correct channel and purpose, and documented evidence. Update the preference to Withdrawn for opt-outs, including WhatsApp replies. A shared destination receives one copy within a campaign.

Choose Email or WhatsApp, select Marketing or Service, and search by name, mobile or email. Select eligible patients across pages up to 500 unique destinations. Review the recipients and content, then queue for the next dispatch or schedule in India time. Keep clinical information out of messages. Review the latest 100 campaigns, reuse text with a new audience or cancel pending messages. In-flight messages cannot be recalled.

The database clock runs every minute. It wakes the Edge Function for due work and periodic health checks. Patient campaigns and contact campaign drafts share one email budget. The database allows up to 20 attempts per rolling 24 hours and 500 per rolling 30 days, at least five minutes apart. It pauses campaigns if a send would leave fewer than 75 daily or 2,250 monthly emails on the shared Resend account. Resend usage is refreshed by the dispatcher. Missing, failed or stale checks pause campaign sends. Contact campaign drafts require another manual send after a pause. Reports, one-off mail, booking notices and verification emails stay outside this limit. They share provider capacity, so the reserve is a threshold and cannot guarantee delivery during high demand. Allow at least 25 days for 500 emails. All CRM WhatsApp campaigns share a database limit of 50 attempts per rolling 24 hours and a minimum 10-minute gap between reservations. Failed or uncertain attempts count. Pending messages resume as capacity opens. This internal safeguard excludes reports and OTPs and provides no guarantee against provider restrictions. Allow about 10 days for 500 recipients and cancel stale offers. The worker checks administrator access, current contact details, recorded consent and destination suppression before dispatch. Provider acceptance does not establish delivery or reading. Investigate unknown outcomes in provider logs before sending again. There is no automatic retry for uncertain sends.

Email uses the server-side RESEND_API_KEY and the existing Nova sender. The unsubscribe link on either channel requires confirmation and suppresses the destination for future patient campaigns on that channel. It does not affect diagnostic reports or the separate contact draft workflow.

WhatsApp uses the same server-side EVOLUTION_API_URL, EVOLUTION_API_KEY and EVOLUTION_INSTANCE as Nova report delivery. The campaign dispatcher reads the connection state and sends individual plain text through Evolution sendText. It never calls the report function. The campaign name is internal. The message includes a link to unsubscribe. Incoming replies are not synced, so record opt-outs received by reply in Contact preferences.

The sender follows Nova’s configured instance. Cancel pending campaigns before replacing the linked number. During a detected disconnection pending sends pause and can resume automatically after reconnection. Messages already submitted with uncertain outcomes are never automatically resent. The scheduler polls for due work every minute and refreshes idle connection status about every six minutes.

Patient support runs at https://crm.novadiagnosticslab.com/portal/ with a separate patient login. Signed-in customers can see linked bookings and balances, change eligible appointments and submit service questions. Staff publish customer-visible responses under **Customer requests**. Reports remain in the main patient portal.

## Build and tests

Use Node 22 or newer from the repository root. Install dependencies with `npm ci` and `npm ci --prefix crm/tests`. Run `node crm/build.mjs` to stage Nova’s letterhead and export the site. Serve locally with `python3 -m http.server 8828 --bind 127.0.0.1 --directory crm/out`. The static server does not run the Worker. Public config defaults to production. Use an isolated project for manual write tests.

- `bash crm/tests/integration/run.sh` replays the application migrations on disposable, network-isolated PostgreSQL 16 with synthetic pre-migration tables and users. It checks booking changes, registration, offline cash and campaign behavior. The hosted cron extension is excluded.
- `node --experimental-strip-types crm/tests/timing.mjs` checks finish projections and pause reasons.
- `node crm/tests/receipts.mjs` simulates Resend and Evolution receipt lookups, mismatched IDs, timeouts and email image loads.
- `node crm/tests/dispatch.mjs` uses mock providers to check email and WhatsApp requests and failure handling.
- `node crm/tests/database.mjs` runs the migrations against synthetic PostgreSQL fixtures in memory.
- `node crm/tests/worker.mjs` checks request routing, authentication, permissions, AI data boundaries and the email relay with simulated services.
- `node crm/tests/browser.mjs` uses installed Chrome. It substitutes synthetic Supabase, AI and messaging responses. An optional first argument selects the site URL. It checks authentication, CRM record creation, three queue workflows, operations navigation, portal cancellation, customer replies and mobile navigation.
- `node crm/tests/public.mjs` checks the deployed login gates, anonymous API denials and Worker authentication without signing in. The registration fixture in the browser suite runs only on 127.0.0.1 with an intercepted registration RPC.
- `npm run build` separately builds the main Nova site and checks navigation.
- `npx wrangler deploy --config crm/wrangler.jsonc` deploys only the CRM. The four December 21 CRM migrations are recorded in Nova’s database. The main site workflow does not apply migrations.

## Other businesses and limits

Each deployment uses one business identity. A trusted operator provisions crm_workspaces and crm_members. Match NEXT_PUBLIC_CRM_ORG, NEXT_PUBLIC_CRM_NAME, NEXT_PUBLIC_CRM_CURRENCY, NEXT_PUBLIC_CRM_ZONE and NEXT_PUBLIC_CRM_INDUSTRY to the workspace. Industry templates include healthcare, dental, it, property, retail and general. Use a separate configuration, Worker and domain per business. The included Worker, database dependencies, operations and portal are Nova-specific. Other industries have starter forms. Self-service SaaS provisioning, automatic online charges, social and SMS integrations, recurring or event-triggered patient campaigns, unrestricted AI analysis and granular per-record roles are outside this release.
