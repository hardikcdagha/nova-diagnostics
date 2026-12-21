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
  let order;
  const tickets = [];
  let active = false,
    records = [];
  await page.route("**/*.supabase.co/**", async (route) => {
    const req = route.request(),
      u = new URL(req.url()),
      path = u.pathname;
    let json = [];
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
    if (path.endsWith("/user")) json = user;
    if (path.endsWith("staff_users"))
      json = active ? { full_name: "Test Staff", role: "admin" } : [];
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
  await page.getByLabel("Work email").fill(user.email);
  await page.getByLabel("Password").fill("fixture-only");
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  await click("Sign in");
  await page.getByText("An active Nova staff account is required.").waitFor();
  active = true;
  await click("Sign in");
  await page.getByText("Overview", { exact: true }).last().waitFor();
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
  await page.getByRole("link", { name: "Nova operations" }).click();
  await page.getByRole("heading", { name: "Nova operations" }).waitFor();
  const destinations = await page
    .locator("main a")
    .evaluateAll((nodes) => nodes.map((x) => x.href));
  assert(destinations.length >= 20);
  for (const url of destinations) {
    await page.goto(url);
    await page
      .getByLabel("Open workflow")
      .waitFor()
      .catch((e) => {
        console.log(url, errors);
        throw e;
      });
    assert(page.url().startsWith(base));
    if (
      url.endsWith("/lab/register/") &&
      new URL(base).hostname === "127.0.0.1"
    ) {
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
  await page.getByLabel("Password").fill("fixture-only");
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
  await click("Open menu");
  await click("Sign out");
  await page.getByLabel("Work email").waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "Login, task, lead, three Nova queues, all operation links, support round trip, AI fixture, mobile and logout OK",
  );
} finally {
  await b.close();
}
