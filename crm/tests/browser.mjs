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
  let active = false,
    records = [];
  await page.route("**/*.supabase.co/**", async (route) => {
    const req = route.request(),
      u = new URL(req.url()),
      path = u.pathname;
    let json = [];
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
  await page.goto(process.argv[2] || "http://127.0.0.1:8828/");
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
    "Inactive account denied, active login, task, lead, mobile layout and sign-out OK",
  );
} finally {
  await b.close();
}
