// Run after npm run build. With NOVA_LIVE_ASSETS=1, fetch only public UI assets
// from the deployed site. Staff sessions and all database traffic stay local.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
const { chromium, webkit } = createRequire(import.meta.url)("playwright");
const base = "http://localhost";
const as_of = "2026-12-22T13:00:00+05:30";
const row = {
  id: 1,
  name: "Lab team",
  account: 1,
  role: "staff",
  browser_id: 2,
  browser: "Chrome",
  platform: "Windows",
  current: false,
  first_seen: "2026-12-22T07:12:00+05:30",
  signed_in: "2026-12-22T07:12:00+05:30",
  last_seen: as_of,
  open: true,
  new_browser: true,
};

async function run(engine, executablePath, width) {
  const browser = await engine.launch({ headless: true, executablePath });
  try {
    const page = await browser.newPage({ viewport: { width, height: 875 }, reducedMotion: "reduce" });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(10000);
    let role = "admin",
      label = null,
      fail = false,
      reads = 0;
    const seen = [];
    await page.addInitScript(() =>
      localStorage.setItem(
        "nova-staff-auth",
        JSON.stringify({
          access_token: "fixture",
          refresh_token: "fixture",
          expires_at: Math.floor(Date.now() / 1000) + 3600,
          user: { id: "staff", email: "admin@example.invalid" },
        }),
      ),
    );
    await page.route("**/*", async (route) => {
      const request = route.request();
      const { origin, pathname: path } = new URL(request.url());
      if (origin === base && request.method() === "GET") {
        if (process.env.NOVA_LIVE_ASSETS === "1") {
          const response = await route.fetch({ url: "https://www.novadiagnosticslab.com" + path });
          return route.fulfill({ response });
        }
        return route.fulfill({ path: resolve("out", "." + path + (path.endsWith("/") ? "index.html" : "")) });
      }
      if (!path.startsWith("/rest/v1/")) return route.abort();
      const key = path.split("/").at(-1);
      const reply = (json) => route.fulfill({ json, headers: { "access-control-allow-origin": "*" } });
      if (key === "staff_users") return reply([{ id: "staff", role }]);
      if (key === "staff_portal_seen") {
        if (role === "admin") await new Promise((resolve) => setTimeout(resolve, 160));
        seen.push(request.postDataJSON());
        return role === "staff" ? route.fulfill({ status: 503 }) : route.fulfill({ status: 204 });
      }
      if (key === "staff_security_overview") {
        reads++;
        if (!seen.length) return reply({ as_of, sessions: [], bursts: [] });
        if (fail) return route.fulfill({ status: 403 });
        return reply({
          as_of,
          sessions: [
            { ...row, label },
            {
              ...row,
              id: 2,
              name: "Admin",
              account: 2,
              role: "admin",
              browser_id: 3,
              platform: "iPhone",
              browser: "Safari",
              new_browser: false,
              current: true,
              signed_in: "2026-12-22T09:11:00+05:30",
            },
            {
              ...row,
              id: 3,
              label: "Office",
              browser_id: 5,
              last_seen: "2026-12-22T11:00:00+05:30",
              new_browser: false,
              signed_in: "2026-12-22T08:29:00+05:30",
            },
            {
              ...row,
              id: 4,
              open: false,
              label: "Front desk",
              new_browser: false,
              signed_in: "2026-12-19T12:00:00+05:30",
            },
          ],
          bursts: [{ name: "Lab team", changes: 6, at: "2026-12-22T12:00:00+05:30" }],
        });
      }
      if (key === "staff_label_browser") {
        const payload = request.postDataJSON();
        assert.equal(payload.p_id, 2);
        label = payload.p_label;
        return route.fulfill({ status: 204 });
      }
      return reply([]);
    });
    const open = () => page.goto(base + "/admin/security/");
    await open();
    const exact = (t) => page.getByText(t, { exact: true });
    await exact("Open (3)").waitFor();
    await exact("Idle").waitFor();
    await exact("New browser for this account").waitFor();
    await exact("Verified results edited").waitFor();
    await exact("Sign-in outside lab hours").waitFor();
    assert.equal(await exact("Ended").count(), 0);
    assert.equal(seen.length, 1);
    assert.deepEqual(Object.keys(seen[0]), ["p_browser"]);
    assert.match(seen[0].p_browser, /^[a-f0-9-]{36}$/);
    if (process.env.NOVA_SHOTS)
      await page.screenshot({ path: resolve(process.env.NOVA_SHOTS, engine.name() + ".png"), fullPage: true });
    await exact("Last 30 days").click();
    await exact("Ended").waitFor();
    await page.getByRole("button", { name: "Rename Browser 2" }).click();
    await page.getByLabel("Browser label", { exact: true }).fill("Reception PC");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await exact("Reception PC").waitFor();
    assert.equal(label, "Reception PC");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.equal(seen.length, 1);
    fail = true;
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    await page.getByText(/Couldn’t load security activity/).waitFor();
    assert.equal(await exact("Reception PC").count(), 0);
    const count = reads;
    role = "staff";
    await open();
    await page.getByRole("heading", { name: /don.t have access/ }).waitFor();
    // Finish fetching late assets (including the staff logo) before closing the browser.
    await page.waitForLoadState("networkidle");
    assert.equal(await page.getByRole("link", { name: "Security" }).count(), 0);
    assert.equal(reads, count);
    assert.equal(seen.at(-1).p_browser, seen[0].p_browser);
    assert.deepEqual(errors, []);
    console.log(engine.name(), width, "dashboard, alerts, browser labels, refresh error, staff access checks passed");
  } finally {
    await browser.close();
  }
}
await run(chromium, process.env.CHROMIUM_PATH, 1440);
await run(webkit, process.env.WEBKIT_PATH, 390);
