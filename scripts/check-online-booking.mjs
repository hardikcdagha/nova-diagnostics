// Run offline with node scripts/check-online-booking.mjs. No Supabase or email requests.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

function compile(path) {
  const source = readFileSync(new URL("../" + path, import.meta.url), "utf8");
  return ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
  }).outputText;
}
const source = compile("src/lib/booking.ts");
const { labSavings, estimate, inr, bookingClosesAt } = await import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));
assert.equal(bookingClosesAt("2026-12-23", "6:30 to 7:30 am", 0), Date.parse("2026-12-22T23:30Z"));
assert.equal(bookingClosesAt("2026-12-23", "4:00 to 5:00 pm", 120), Date.parse("2026-12-23T08:30Z"));
assert.equal(bookingClosesAt("2026-12-23", "11:45 am to 12:00 pm", 90), Date.parse("2026-12-23T04:45Z"));
assert.equal(bookingClosesAt("2026-12-23", "12:00 pm to 1:00 pm", 90), Date.parse("2026-12-23T05:00Z"));
for (const [subtotal, expected] of [[0,0],[499.99,0],[500,25],[500.10,25.01],[800,40],[2000,100],[2900,100]]) {
  assert.equal(labSavings(subtotal), expected);
}
assert.equal(inr(42.5), "₹42.50");
const pair = [{ code: "A", name: "Test A", price_inr: 200 }, { code: "B", name: "Test B", price_inr: 600 }];
const lab = estimate(pair, "lab");
const home = estimate(pair, "home");
assert.equal(lab.total, 760);
assert.equal(home.total, 800);
assert.equal(home.collection_fee, 0);
assert.equal(estimate([pair[0], undefined], "lab").total, null);
assert.equal(estimate([], "home").total, null);

// Public packages keep their dated offer price. Only standalone tests earn lab savings.
const { packages } = await import("data:text/javascript;base64," + Buffer.from(compile("src/data/packages.ts")).toString("base64"));
const { overlaps } = await import("data:text/javascript;base64," + Buffer.from(compile("src/lib/overlaps.ts")).toString("base64"));
const { isChristmas, regularFrom } = await import("../src/lib/christmas.mjs");
const now = Date.now;
try {
  for (const [time, expected] of [[regularFrom - 1, [500,2500,500,500,2900,800]], [regularFrom, [800,3000,600,600,3500,1200]]]) {
    Date.now = () => time;
    const lines = packages.map(p => ({ code:p.code, name:p.name, price_inr:isChristmas() ? p.christmasPrice : p.packagePrice }));
    assert.equal(new Set(lines.map(t => t.code)).size, 6);
    assert.deepEqual(lines.map(t => t.price_inr), expected);
    for (const item of lines) {
      assert.equal(estimate([item], "lab").total, item.price_inr);
      assert.equal(estimate([item], "home").total, item.price_inr);
      assert.equal(estimate([item, pair[0]], "lab").discount, 0);
      assert.equal(estimate([item, ...pair], "lab").total, item.price_inr + 760);
    }
    assert.equal(overlaps([lines[0], { code:"CBC", name:"CBC" }]).length,1);
  }
} finally { Date.now = now; }

// Exercise the real handler and capture both message formats without a network.
let handler, sent, row, staff = true;
const edge = compile("supabase/functions/send-home-collection-email/index.ts").replace(/^import .*;$/gm, "");
vm.runInNewContext(edge, {
  Response,
  Deno: { serve: fn => { handler = fn; }, env: { get: () => "fixture" } },
  createClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: "test" } } }) },
    from: table => ({
      select() { return this; }, update() { return this; }, eq() { return this; },
      async maybeSingle() { return { data: table === "staff_users" ? staff && { id: "test" } : row }; },
    }),
  }),
  fetch: async (_, opts) => {
    sent = JSON.parse(opts.body);
    return Response.json({ id: "mock" });
  },
});
const request = () => new Request("https://example.test", {
  method: "POST", headers: { Authorization: "Bearer test" }, body: JSON.stringify({ requestId: "local" }),
});
for (const mode of ["lab", "home", null]) {
  row = { full_name: "<Test>", email: "test@example.invalid", visit_mode: mode, confirmed_date: "2026-12-23",
    confirmed_time_slot: "8:30 to 9:30 am", confirmed_address: "Example", confirmed_test_package: "A, B",
    test_package_required: "A, B", booking_quote: mode === "lab" ? lab : mode === "home" ? home : null };
  const isLab = mode === "lab";
  assert.equal((await handler(request())).status, 200);
  assert(sent.subject.includes(isLab ? "Lab Visit" : "Home Collection"));
  assert(sent.html.includes("&lt;Test&gt;"));
  for (const body of [sent.html, sent.text]) {
    assert(body.includes(isLab ? "Please arrive at the lab" : "Please be available"));
    assert(body.includes("23 December 2026"));
    if (mode) assert(body.includes(isLab ? "₹760" : "₹800"));
    else assert(!body.includes("₹"));
  }
  row.confirmed_test_package = "B";
  assert.equal((await handler(request())).status, 200);
  assert(!sent.text.includes("₹") && !sent.html.includes("₹"));
}
row.online_reference="synthetic";
row.booking_contact_email="contact@example.invalid";
assert.equal((await handler(request())).status,200);
assert.equal(sent.to[0],"contact@example.invalid");
row.booking_contact_email=null;
sent=null;
assert.equal((await handler(request())).status,422);
assert.equal(sent,null);
staff = false;
sent = null;
assert.equal((await handler(request())).status, 403);
assert.equal(sent, null);
console.log("Booking amounts, lab, home and legacy confirmation messages and staff access passed.");
