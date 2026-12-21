import assert from "node:assert/strict";
import { chromium } from "playwright";
import config from "../../scripts/public-config.cjs";
const host = "https://crm.novadiagnosticslab.com";
const b = await chromium.launch({ channel: "chrome", headless: true });
try {
  const page = await b.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  for (const route of [
    "/",
    "/admin/",
    "/admin/lab/register/",
    "/admin/users/",
    "/portal/",
  ]) {
    const response = await page.goto(host + route);
    assert.equal(response.status(), 200);
    assert.match(response.headers()["x-robots-tag"], /noindex/);
    const button = page.getByRole("button", { name: "Sign in", exact: true });
    await button.waitFor({ timeout: 10000 });
    assert(await button.isEnabled());
    assert.equal(await page.locator(".crmDesk, .operationsBar").count(), 0);
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  }
  assert.deepEqual(errors, []);
} finally {
  await b.close();
}
for (const route of [
  "/api/assistant",
  "/functions/v1/send-staff-email",
  "/functions/v1/send-whatsapp",
  "/functions/v1/manage-staff",
]) {
  const r = await fetch(host + route, {
    method: "POST",
    headers: { "content-type": "application/json", origin: host },
    body: "{}",
  });
  assert.equal(r.status, 401);
}
for (const table of [
  "crm_records",
  "crm_workspaces",
  "crm_history",
  "crm_files",
  "crm_requests",
  "crm_members",
]) {
  const r = await fetch(
    config.SUPABASE_URL + "/rest/v1/" + table + "?limit=0",
    { headers: { apikey: config.SUPABASE_ANON_KEY } },
  );
  assert.equal(r.status, 401);
  assert.equal((await r.json()).code, "42501");
}
const dashboard = await fetch(
  config.SUPABASE_URL + "/rest/v1/rpc/crm_campaign_status",
  {
    method: "POST",
    headers: {
      apikey: config.SUPABASE_ANON_KEY,
      "content-type": "application/json",
    },
    body: "{}",
  },
);
assert.equal(dashboard.status, 401);
assert.equal((await dashboard.json()).code, "42501");
for (const [rpc, body] of [
  ["crm_campaign_recipients", {}],
  ["crm_retry_campaign", { failures: [] }],
]) {
  const result = await fetch(config.SUPABASE_URL + "/rest/v1/rpc/" + rpc, {
    method: "POST",
    headers: {
      apikey: config.SUPABASE_ANON_KEY,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      campaign_id: "00000000-0000-0000-0000-000000000000",
      ...body,
    }),
  });
  assert.equal(result.status, 401);
  assert.equal((await result.json()).code, "42501");
}
console.log(
  "Live mobile sign-in gates, Worker access and nine anonymous database denials OK",
);
const receiptRpc = await fetch(
  config.SUPABASE_URL + "/rest/v1/rpc/crm_receipts",
  {
    method: "POST",
    headers: {
      apikey: config.SUPABASE_ANON_KEY,
      "content-type": "application/json",
    },
    body: JSON.stringify({ action: "poll", args: {} }),
  },
);
assert.equal(receiptRpc.status, 401);
const receiptUrl = config.SUPABASE_URL + "/functions/v1/crm-receipts";
assert.equal((await fetch(receiptUrl, { method: "POST" })).status, 403);
const image = await fetch(receiptUrl + "?open=" + crypto.randomUUID());
assert.equal(image.status, 200);
assert.match(image.headers.get("content-type"), /image\/gif/);
assert.equal(
  Buffer.from(await image.arrayBuffer())
    .subarray(0, 3)
    .toString(),
  "GIF",
);
console.log(
  "Receipt RPC and scheduler reject anonymous access. Nonexistent image token returns a generic GIF.",
);
