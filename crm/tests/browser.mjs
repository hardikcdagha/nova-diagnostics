import { chromium } from "playwright";
import assert from "node:assert/strict";
const b = await chromium.launch({ channel: "chrome", headless: true });
try {
  const page = await b.newPage({ viewport: { width: 1220, height: 820 } });
  page.setDefaultTimeout(9000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const user = {
    id: "123",
    email: "user@example.invalid",
    role: "authenticated",
  };
  const enquiry = {
    id: "f3068cb4-3057-4eb1-aac9-97ac889407aa",
    full_name: "Synthetic enquiry",
    mobile: "0000000000",
    email: "user@example.invalid",
    message: "Fixture",
    created_at: "2026-12-21T11:00:00Z",
    updated_at: "2026-12-21T11:00:00Z",
    status: "Viewed",
  };
  const queues = {
    home_collection_requests: {
      ...enquiry,
      online_reference: "TEST-1",
      visit_mode: "home",
      full_name: "Sample booking",
      preferred_date: "2027-01-30",
      preferred_time_slot: "9 am",
      area_location: "Fixture",
      full_address: "Test",
      test_package_required: "Fixture",
    },
    prescription_requests: { ...enquiry, full_name: "Sample prescription" },
  };
  const recipients = [
    "accepted",
    "pending",
    "failed",
    "unknown",
    "failed",
    "failed",
  ].map((state, i) => ({
    id: "delivery-" + i,
    name: "Patient " + i,
    contact: "•••• 123" + i,
    state,
    revision: 0,
    history: [],
    blocked: i === 5 ? "No current consent" : null,
    reason:
      state === "failed"
        ? "Provider rate or sending limit reached (HTTP 429)"
        : null,
  }));
  let scheduled,
    staffOnly = false,
    staffLookups = 0;
  let order;
  const tickets = [];
  const teammate = {
    id: "fixture-staff",
    email: "staff@example.invalid",
    role: "staff",
    full_name: "Example Staff",
    active: true,
    password_set: true,
  };
  const staffChanges = [];
  let authChecks = 0;
  let active = false,
    records = [];
  await page.route("**/*.supabase.co/**", async (route) => {
    const req = route.request(),
      u = new URL(req.url()),
      path = u.pathname;
    let json = [];
    if (path.endsWith("crm_campaign_recipients")) {
      assert.equal(req.postDataJSON().campaign_id, scheduled.id);
      const stamp = "2026-12-21T12:02:00Z";
      json = recipients.map((r, i) =>
        i === 0 ? { ...r, engaged: stamp, delivered: stamp } : r,
      );
      if (scheduled.channel === "Email")
        json.push({
          ...recipients[0],
          id: "bounced",
          name: "Bounce fixture",
          bounced: stamp,
        });
    }
    if (path.endsWith("crm_retry_campaign")) {
      const { campaign_id, failures } = req.postDataJSON();
      assert.equal(campaign_id, scheduled.id);
      json = 0;
      for (const { id, revision } of failures) {
        const row = recipients.find((r) => r.id === id);
        assert.equal(row.state, "failed");
        assert.equal(row.blocked, null);
        assert.equal(row.revision, revision);
        row.state = "pending";
        row.revision++;
        row.history = [
          { requested: "2026-12-21T12:00:00Z", reason: row.reason },
        ];
        row.reason = null;
        json++;
      }
    }
    if (path.endsWith("crm_campaign_status"))
      json = {
        as_of: "2026-12-21T12:00:00Z",
        checked: "2026-12-21T11:59:00Z",
        provider: {
          daily: { used: 25, limit: 100 },
          monthly: { used: 75, limit: 3000 },
        },
        channels: {
          Email: {
            sent: 2,
            pending: scheduled?.channel === "Email" ? 2 : 0,
            daily: 20,
            monthly: 500,
            gap: 5,
            attempts: ["2026-12-21T01:00:00Z", "2026-12-21T02:00:00Z"],
          },
          WhatsApp: {
            sent: 0,
            pending: scheduled?.channel === "WhatsApp" ? 2 : 0,
            daily: 50,
            monthly: null,
            gap: 10,
            attempts: [],
          },
        },
        email: true,
        email_hold: "Capacity reserved for reports and essential email",
        online: true,
        whatsapp: true,
        items: scheduled
          ? [
              {
                ...scheduled,
                sending: 0,
                stopped: 0,
                pending: 2,
                total: 2,
                accepted: 0,
                skipped: 0,
                failed: 0,
                uncertain: 0,
              },
            ]
          : [],
      };
    if (path.endsWith("crm_patient_campaign")) {
      const { action, args } = req.postDataJSON();
      if (staffOnly) staffLookups++;
      if (action === "patients")
        json = ["One", "Two", "Three", "Four"].map((full_name, i) => ({
          id: String(i),
          full_name,
          destination:
            args.channel === "WhatsApp"
              ? "91999999999" + (i === 3 ? 0 : i)
              : (i === 3 ? 0 : i) + "@example.invalid",
          eligible: i !== 2,
        }));
      if (action === "schedule") {
        scheduled = args;
        json = args.id;
      }
      if (action === "cancel") {
        scheduled = null;
        json = true;
      }
    }
    if (path.endsWith("lab_tests"))
      json = [
        {
          id: "fixture",
          name: "Fixture test",
          code: "FX",
          price_inr: 410,
          is_active: true,
          lab_test_components: [],
          lab_test_prices: [],
        },
      ];
    if (path.endsWith("lab_peek_lab_no")) json = "SIMULATION";
    if (path.endsWith("lab_register_visit")) {
      order = req.postDataJSON().p;
      json = {
        visit_id: "fixture",
        lab_no: "SIMULATION",
        bill_no: "SIMULATED",
      };
    }
    if (order && path.endsWith("lab_visits"))
      json = [
        {
          id: "fixture",
          patient_name: order.patient_name,
          lab_visit_tests: [{ test_name: "Fixture test", status: "pending" }],
          lab_results: [],
          lab_invoices: [],
          priority: "routine",
          status: "registered",
          lab_no: "SIMULATION",
          visit_date: "2026-12-21",
          created_at: "2026-12-21T11:00:00Z",
        },
      ];

    if (path.endsWith("nova_payments"))
      json = [{ booking_id: enquiry.id, total: 123, paid: 30 }];
    if (path.endsWith("nova_appointment")) {
      const { action, request_key } = req.postDataJSON();
      assert.equal(request_key, enquiry.id);
      assert.equal(action, "cancel");
      queues.home_collection_requests.status = "Cancelled";
    }
    if (path.endsWith("lab_insights"))
      json = {
        visits: 0,
        patients: 0,
        new_patients: 0,
        tests: 0,
        urgent: 0,
        home: 0,
        published: 0,
        billed: 0,
        discount: 0,
        collected: 0,
        dues: 0,
        tat_hours: null,
        by_day: [],
        top_tests: [],
        by_doctor: [],
        by_mode: {},
        by_department: [],
      };
    if (path.endsWith("crm_nova_summary"))
      json = { billed: 0, collected: 0, forecast: 0, referrals: [] };

    const queue = queues[path.split("/").at(-1)];
    if (queue) {
      if (req.method() === "PATCH") {
        Object.assign(queue, req.postDataJSON());
        json = { id: queue.id };
      } else json = [queue];
    }
    if (path.endsWith("crm_requests")) {
      if (req.method() === "POST") {
        tickets.push({
          id: "ticket",
          ...req.postDataJSON(),
          status: "Open",
          updated_at: "1",
        });
        json = { id: "ticket" };
      } else if (req.method() === "PATCH") {
        Object.assign(tickets[0], req.postDataJSON(), { updated_at: "2" });
        json = { id: "ticket" };
      } else json = tickets;
    }
    if (path.endsWith("contact_enquiries")) {
      if (req.method() === "PATCH") {
        Object.assign(enquiry, req.postDataJSON());
        json = { id: enquiry.id };
      } else json = [enquiry];
    }
    if (path.endsWith("logout")) return route.fulfill({ status: 204 });
    if (path.endsWith("/token"))
      json = {
        access_token:
          "eyJhbGciOiJIUzI1NiJ9." +
          Buffer.from(
            JSON.stringify({
              sub: "123",
              exp: Math.floor(Date.now() / 1000) + 3600,
            }),
          ).toString("base64url") +
          ".abcd",
        token_type: "bearer",
        expires_in: 3600,
        refresh_token: "mock",
        user,
      };
    if (path.endsWith("/user")) {
      authChecks++;
      json = user;
    }
    if (path.endsWith("staff_users"))
      json = active
        ? { full_name: "Test Staff", role: staffOnly ? "staff" : "admin" }
        : [];
    if (path.endsWith("/staff_list_users")) json = [teammate];
    if (path.endsWith("/staff_update_user")) {
      const patch = req.postDataJSON();
      staffChanges.push(patch);
      teammate.active = patch.p_active;
      json = true;
    }
    if (path.endsWith("crm_records")) {
      if (req.method() === "POST") {
        records.push({ ...req.postDataJSON(), id: "1" });
        json = { id: "1" };
      } else
        json = records.filter(
          (r) => "eq." + r.kind === u.searchParams.get("kind"),
        );
    }
    await route.fulfill({
      json,
      headers: {
        "access-control-allow-origin": "*",
        "content-range": "0-0/" + (json?.length || 0),
      },
    });
  });
  const base = process.argv[2] || "http://127.0.0.1:8828/";
  await page.route("**/functions/v1/**", (r) =>
    r.fulfill({ json: { success: true } }),
  );
  await page.route("**/api/assistant", (r) =>
    r.fulfill({ json: { draft: "Synthetic draft" } }),
  );
  await page.goto(base);
  const shot = async (name) => {
    if (process.env.CRM_PREVIEW) {
      await page.evaluate(() => document.fonts.ready);
      await page.evaluate(
        () =>
          new Promise((r) =>
            requestAnimationFrame(() => requestAnimationFrame(() => r(true))),
          ),
      );
      await page.screenshot({ path: "/tmp/qa-" + name + ".png" });
    }
  };
  await shot("login");
  await page.getByLabel("Work email").fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill("fixture-only");
  const click = async (name) => {
    const target = page.getByRole("button", { name, exact: true });
    await target.click();
  };

  await click("Sign in");
  await page.getByText("An active Nova staff account is required.").waitFor();
  active = true;
  await click("Sign in");
  await page.getByText("Overview", { exact: true }).last().waitFor();
  await page.getByText("Recent requests").waitFor();
  await shot("desk");
  assert.equal(await page.locator(".topPill,.tabs").count(), 0);
  const menu = page.getByRole("navigation", { name: "Staff menu" });
  await menu.getByRole("button", { name: "Staff access" }).waitFor();
  const portal = page.getByRole("link", { name: "Staff portal" });
  assert.equal(
    await portal.getAttribute("href"),
    "https://www.novadiagnosticslab.com/admin/dashboard/",
  );
  assert.equal(await portal.getAttribute("target"), "_blank");
  assert.equal(await menu.locator('a[href^="/admin/"]').count(), 0);
  await page.getByLabel("Filter menu").fill("patient campaigns");
  assert.equal(await menu.locator("a, button").count(), 1);
  await page.getByLabel("Filter menu").clear();
  await click("Patient campaigns");
  await page.getByText(/Bulk email paused/).waitFor();
  await page.getByText("One", { exact: false }).first().waitFor();
  await page.locator(".audience label").last().waitFor();
  await click("Select eligible on page");
  await page.getByText("Recipients · 2 of 500 selected").waitFor();
  await page.getByLabel("Email subject").fill("Special offer");
  await page.locator(".campaign textarea").fill("Offer text");
  await page.getByLabel("Schedule in India time").fill("2030-12-24T13:00");
  await shot("campaign");
  await click("Review campaign");
  await click("Schedule · 2");
  await page.getByText("Campaign queued.", { exact: false }).waitFor();
  assert.equal(scheduled.due, "2030-12-24T07:30:00.000Z");
  assert.equal(scheduled.audience.length, 2);
  await click("View recipients for Special offer");
  await page.getByLabel("Delivery status").selectOption("bounced");
  await page.getByText("Bounce fixture").waitFor();
  await page.getByLabel("Delivery status").selectOption("opened");
  await page.getByText(/Opened ·/).waitFor();
  await page.getByText(/Delivered ·/).waitFor();
  await click("Close recipients");
  page.once("dialog", (d) => d.accept());
  await click("Cancel pending");
  await page.getByText("Pending messages cancelled.").waitFor();
  await click("WhatsApp");
  await page.getByText(/50 attempts in any 24 hours/).waitFor();
  await page.getByText("Nova WhatsApp connected", { exact: false }).waitFor();
  await page.locator(".audience label").last().waitFor();
  await click("Select eligible on page");
  await page.getByLabel("Campaign name").fill("Holiday");
  await page.locator(".campaign textarea").fill("Our weekend offer 🎁");
  await page.getByLabel("Schedule in India time").fill("2030-12-24T13:00");
  await click("Review campaign");
  await click("Schedule · 2");
  await page.getByText("Campaign queued.", { exact: false }).waitFor();
  assert.equal(scheduled.due, "2030-12-24T07:30:00.000Z");
  assert.equal(scheduled.body, "Our weekend offer 🎁");
  assert.equal(scheduled.channel, "WhatsApp");
  assert.deepEqual(
    scheduled.audience.map((a) => a.destination),
    ["919999999990", "919999999991"],
  );
  await page.getByText(/Estimated finish/).waitFor();
  await page.getByText(/18 of 20 attempts left/).waitFor();
  await page.getByText(/0 sent · 2 pending/).waitFor();
  await shot("queue");
  await click("View recipients for Holiday");
  await page
    .getByRole("dialog")
    .getByText("Patient 0", { exact: true })
    .waitFor();
  await page.getByLabel("Delivery status").selectOption("failed");
  await shot("failedpatients");
  await page.keyboard.press("Escape");
  await click("Reuse message");
  assert.equal(
    await page.locator(".campaign textarea").inputValue(),
    "Our weekend offer 🎁",
  );
  await page.setViewportSize({ width: 390, height: 790 });
  await shot("whatsapp");
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.setViewportSize({ width: 1220, height: 820 });
  await click("Tasks");
  await page.getByLabel("Work filter").waitFor();
  for (const width of [1257, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 790 });
    await shot("tasks" + width);
    if (width === 390) {
      await click("Open menu");
      await menu.waitFor();
      await shot("drawer");
      await page.keyboard.press("Escape");
      await menu.waitFor({ state: "hidden" });
      await click("Open menu");
      await click("Overview");
      await menu.waitFor({ state: "hidden" });
      await click("Open menu");
      await click("Tasks");
      await page.getByLabel("Work filter").waitFor();
    }
    const controls = await page.locator(".filters select").all();
    assert.equal(controls.length, 2);
    for (const select of controls) {
      const metrics = await select.evaluate((el) => {
        const box = el.getBoundingClientRect(),
          arrow = el.nextElementSibling.getBoundingClientRect();
        return [
          getComputedStyle(el).appearance,
          box.right - arrow.right,
          Math.abs(box.top + box.height / 2 - arrow.top - arrow.height / 2),
          parseFloat(getComputedStyle(el).paddingRight),
          document.documentElement.scrollWidth - innerWidth,
        ];
      });
      assert(
        metrics[0] === "none" &&
          metrics[1] >= 11 &&
          metrics[2] < 1 &&
          metrics[3] >= 36 &&
          metrics[4] <= 0,
        JSON.stringify(metrics),
      );
    }
  }
  await page.setViewportSize({ width: 1220, height: 820 });
  await page.getByLabel("Work filter").selectOption("stale");
  await page.getByLabel("Status", { exact: true }).selectOption("Completed");
  await click("Overview");
  await click("New task");
  await page.getByLabel("Name or title").fill("Sample follow-up");
  await click("Save changes");
  await page.getByText("Sample follow-up").waitFor();
  await click("Leads");
  await click("Add record");
  await page.getByLabel("Name or title").fill("Sample lead");
  await click("Save changes");
  await page.getByText("Sample lead").waitFor();
  await click("Enquiries");
  await page.getByText("Synthetic enquiry", { exact: true }).click();
  await page.getByRole("dialog").getByLabel("Status").selectOption("Contacted");
  page.once("dialog", (d) => d.accept());
  await click("Save changes");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  assert.equal(enquiry.status, "Contacted");
  await page.getByText("Synthetic enquiry", { exact: true }).click();
  await page.getByText("Reply or propose tests").click();
  await page.locator("#queue-status").waitFor();
  assert.equal(await page.locator("#queue-status").inputValue(), "Contacted");
  await page.locator("#queue-status").selectOption("Resolved");
  await page
    .waitForResponse(
      (r) =>
        r.url().includes("contact_enquiries") &&
        r.request().method() === "PATCH",
      { timeout: 1500 },
    )
    .catch(() => {});
  assert.equal(enquiry.status, "Resolved");
  await page.goto(base);
  await click("Enquiries");
  await page.locator("mark").filter({ hasText: "Resolved" }).waitFor();
  for (const [table, module, action, next] of [
    [
      "home_collection_requests",
      "Test bookings",
      "Manage appointment",
      "Called",
    ],
    [
      "prescription_requests",
      "Prescription requests",
      "Manage request",
      "Contacted",
    ],
  ]) {
    await click(module);
    await page.getByText(queues[table].full_name, { exact: true }).click();
    await page.getByText(action, { exact: true }).click();
    await page.locator("#queue-status").waitFor();
    const changed = page.waitForResponse(
      (r) => r.url().includes(table) && r.request().method() === "PATCH",
    );
    await page.locator("#queue-status").selectOption(next);
    await changed;
    assert.equal(queues[table].status, next);
    await page.goto(base);
    await click(module);
    await page.locator("mark").filter({ hasText: next }).waitFor();
  }
  await click("Customer requests");
  await click("Refresh requests");
  await click("Communications");
  await click("Add record");
  await click("Generate AI draft");

  await page.waitForFunction(() =>
    Array.from(document.querySelectorAll("textarea")).some(
      (x) => x.value === "Synthetic draft",
    ),
  );
  await click("Close");
  assert.equal(await menu.getByText("Nova operations").count(), 0);
  const destinations = [
    "home-collections",
    "enquiries",
    "prescription-requests",
    "lab/patients",
    "lab/register",
    "reports",
    "reports/upload",
    "lab/collection",
    "lab",
    "lab/review",
    "lab/worksheet",
    "lab/critical",
    "lab/qc",
    "lab/doctors",
    "lab/referrals",
    "lab/daybook",
    "lab/inventory",
    "lab/master",
    "lab/insights",
    "users",
    "activity",
  ].map((path) => base + "admin/" + path + "/");
  const checksBeforeNavigation = authChecks;
  const documentStart = await page.evaluate(() => performance.timeOrigin);
  await click("Test bookings");
  await page
    .getByText(queues.home_collection_requests.full_name, { exact: true })
    .click();
  await page.getByText("Manage appointment", { exact: true }).click();
  await page.locator("#queue-status").waitFor();
  await page.keyboard.press("Escape");
  await page.locator("#queue-status").waitFor({ state: "hidden" });
  await page.setViewportSize({ width: 390, height: 800 });
  await click("Open menu");
  await menu.getByRole("link", { name: "Tasks", exact: true }).click();
  await page.getByRole("heading", { name: "Tasks", exact: true }).waitFor();
  assert.equal(
    await page.evaluate(() => performance.timeOrigin),
    documentStart,
  );
  assert.equal(authChecks, checksBeforeNavigation);
  await page.setViewportSize({ width: 1220, height: 820 });
  await page.goto(base + "admin/");
  await page.getByRole("heading", { name: "Overview", exact: true }).waitFor();
  for (const url of destinations) {
    await page.goto(url);
    await page.waitForURL(url.replace("/lab/referrals/", "/lab/doctors/"));
    await page.locator(".staffFrame main#main").waitFor({ state: "attached" });
    assert(page.url().startsWith(base));
    if (url.endsWith("/admin/users/")) {
      const actions = page.getByRole("button", {
        name: "Actions for " + teammate.email,
      });
      await actions.click();
      await page.getByRole("menuitem", { name: "Remove access" }).click();
      await click("Remove access");
      const row = page.getByRole("row").filter({ hasText: teammate.email });
      const restore = row.getByRole("button", { name: "Restore access" });
      await restore.waitFor();
      assert.equal(
        await row.evaluate((el) => getComputedStyle(el).opacity),
        "1",
      );
      await actions.click();
      assert(
        await page
          .getByRole("menuitem", { name: "Restore access" })
          .isEnabled(),
      );
      await actions.click();
      await restore.click();
      await row.getByText("Active", { exact: true }).waitFor();
      assert.equal(await restore.count(), 0);
      await page.getByText("Access restored", { exact: true }).waitFor();
      assert.deepEqual(
        staffChanges,
        [false, true].map((p_active) => ({
          p_staff_id: teammate.id,
          p_role: "staff",
          p_full_name: teammate.full_name,
          p_active,
        })),
      );
    }
    if (
      url.endsWith("/lab/register/") &&
      new URL(base).hostname === "127.0.0.1"
    ) {
      await shot("registration");
      await page.locator("#rg-name").fill("Synthetic example");
      await page.locator("#rg-sex").selectOption({ index: 1 });
      await page.getByText("Fixture test", { exact: true }).first().click();
      await page.locator("#rg-pay").fill("0");
      const register = page.waitForResponse((res) =>
        res.url().endsWith("/rpc/lab_register_visit"),
      );
      await page.locator("#rg-next").click();
      await register;
      assert.equal(order.tests[0].price_inr, 410);
      assert.equal(order.payment, null);
      await page.goto(base);
      await click("Lab visits");
      await page
        .locator("strong")
        .filter({ hasText: "Synthetic" })
        .first()
        .waitFor();
      order = undefined;
    }
    if (errors.length) throw Error(url + " " + errors.join(","));
  }
  await page.goto(base + "portal/");
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill("fixture-only");
  await click("Sign in");
  await page.locator("summary").filter({ hasText: "Sample booking" }).click();
  await page.getByText(/Balance.*93/).waitFor();
  await click("Cancel booking");
  await click("Yes, cancel booking");
  await page.locator("summary").filter({ hasText: "Cancelled" }).waitFor();
  await page.getByLabel("Subject").fill("Service request");
  await page.getByLabel("Message").fill("Fixture question");
  await click("Submit request");
  await page.getByText("Fixture question").waitFor();
  await page.goto(base);
  await click("Test bookings");
  await page.locator("mark").filter({ hasText: "Cancelled" }).waitFor();
  await click("Customer requests");
  await page.getByLabel("Customer-visible reply").fill("Fixture answer");
  page.once("dialog", (d) => d.accept());
  await click("Publish reply");
  await page.getByText("Reply published.").waitFor();
  await page.goto(base + "portal/");
  await page.getByText(/Fixture answer/).waitFor();
  await click("Sign out");
  await page.goto(base);
  await page.getByRole("heading", { name: "Overview" }).waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await shot("mobile");
  await page.goto("about:blank");
  staffOnly = true;
  await page.goto(base + "#Patient%20campaigns");
  await page.getByText(/Estimated finish/).waitFor();
  await page.getByText(/50 of 50 attempts left/).waitFor();
  await shot("staffqueue");
  await page.locator(".campaignJob").first().scrollIntoViewIfNeeded();
  await shot("staffprogress");
  assert.equal(
    await page
      .getByRole("region", { name: "Email limits" })
      .locator("dd")
      .last()
      .innerText(),
    "0",
  );
  assert.equal(
    await page.getByText("New campaign", { exact: true }).count(),
    0,
  );
  assert.equal(await page.getByText("Cancel pending").count(), 0);
  assert.equal(await page.getByText("Reuse message").count(), 0);
  assert.equal(staffLookups, 0);
  await click("View recipients for Holiday");
  const drawer = page.getByRole("dialog");
  await drawer.getByText("Patient 1", { exact: true }).waitFor();
  await page.getByLabel("Delivery status").selectOption("read");
  await drawer.getByText(/Read ·/).waitFor();
  await drawer.getByText(/Delivered ·/).waitFor();
  await shot("read");
  await page.getByLabel("Delivery status").selectOption("accepted");
  assert.equal(await drawer.locator(".recipientItem").count(), 1);
  assert.equal(await drawer.getByRole("button", { name: /Retry/ }).count(), 0);
  await page.getByLabel("Delivery status").selectOption("unknown");
  assert.equal(await drawer.getByRole("button", { name: /Retry/ }).count(), 0);
  await page.getByLabel("Delivery status").selectOption("failed");
  await shot("mobilefailures");
  assert(await drawer.evaluate((el) => el.scrollWidth <= el.clientWidth));
  await page.getByLabel("Search recipients").fill("Patient 2");
  assert.equal(await drawer.locator(".recipientItem").count(), 1);
  page.once("dialog", (d) => d.accept());
  await click("Retry for Patient 2");
  await drawer.getByText("1 of 1 queued for retry.").waitFor();
  await page.getByLabel("Search recipients").fill("");
  await drawer.getByText(/Retry unavailable/).waitFor();
  page.once("dialog", (d) => d.accept());
  await click("Retry failed (1)");
  await drawer
    .getByRole("button", { name: /Retry failed/ })
    .waitFor({ state: "hidden" });
  await page.getByLabel("Delivery status").selectOption("pending");
  assert.equal(await drawer.locator(".recipientItem").count(), 3);
  assert.equal(await drawer.getByText("Previous failures (1)").count(), 2);
  await click("Close recipients");
  assert.equal(staffLookups, 0);
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await click("Open menu");
  await menu.waitFor();
  assert.equal(await menu.getByText(/Staff access|Audit log/).count(), 0);
  await click("Sign out");
  await page.getByLabel("Work email").waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "Login, task, lead, three Nova queues, all operation links, support round trip, AI fixture, mobile and logout OK",
  );
} finally {
  await b.close();
}
