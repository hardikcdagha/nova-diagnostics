import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
const config = {
  SUPABASE_URL: "https://fixture.invalid",
  SUPABASE_SERVICE_ROLE_KEY: "synthetic",
  RESEND_API_KEY: "mock",
  EVOLUTION_API_URL: "https://evolution.invalid/",
  EVOLUTION_API_KEY: "mock-evolution",
  EVOLUTION_INSTANCE: "temporary number",
};
let handler;
globalThis.Deno = {
  env: { get: (k) => config[k] },
  serve: (f) => (handler = f),
};
const jobs = ["Email", "WhatsApp", "Email", "WhatsApp"].map((channel) => ({
  id: randomUUID(),
  channel,
  revision: 1,
  subject: "Offer",
  body: channel === "Email" ? "Special <script>" : "Special",
  open_key: randomUUID(),
  token: randomUUID(),
  destination: channel === "Email" ? "fixture@example.invalid" : "919999999999",
}));
const outcomes = [],
  states = [],
  calls = [];
let online = true,
  checks = 0;
globalThis.fetch = async (url, opts) => {
  if (url === "https://api.resend.com/usage") {
    assert.equal(opts.method, "GET");
    assert.equal(opts.headers.Authorization, "Bearer mock");
    return online
      ? Response.json({
          emails: {
            daily: { limit: 100, used: 4 },
            monthly: { limit: 3000, used: 6 },
          },
          rate_limit: 10,
        })
      : new Response(null, { status: 429 });
  }
  if (opts.method === "GET") {
    checks++;
    assert.equal(
      url,
      "https://evolution.invalid/instance/connectionState/temporary%20number",
    );
    assert.equal(opts.headers.apikey, "mock-evolution");
    return Response.json({ instance: { state: online ? "open" : "close" } });
  }
  const data = JSON.parse(opts.body);
  if (url.startsWith(config.SUPABASE_URL)) {
    const { action, args } = data;
    if (args.secret !== "mock") return new Response(null, { status: 403 });
    if (action === "ready") {
      assert.equal(args.whatsapp, online);
      assert.equal(args.usage.status, online ? 200 : 429);
      if (online) assert.deepEqual(args.usage.daily, { limit: 100, used: 4 });
    }
    if (action === "claim")
      return Response.json(online ? jobs.shift() || null : null);
    if (action === "finish") {
      states.push(args.state);
      outcomes.push(args);
    }
    return Response.json(true);
  }
  calls.push({ url, data, headers: opts.headers });
  if (calls.length === 3)
    return Response.json({ message: "recipient information" }, { status: 429 });
  if (calls.length === 4) throw Error("timeout");
  return Response.json({ id: "mail", key: { id: "wa" } });
};
await import("../../supabase/functions/crm-dispatch/index.js");
const run = (secret) =>
  handler(
    new Request("https://fixture.invalid", {
      method: "POST",
      headers: { "x-crm-dispatch": secret },
    }),
  );
assert.equal((await run("wrong")).status, 403);
assert.equal(calls.length, 0);
assert.equal(checks, 0);
online = false;
assert.equal((await run("mock")).status, 204);
assert.equal(calls.length, 0);
online = true;
assert.equal((await run("mock")).status, 204);
assert.deepEqual(states, ["accepted", "accepted", "failed", "unknown"]);
assert.match(outcomes[2].reason, /limit reached/);
assert(!outcomes[2].reason.includes("recipient information"));
assert.match(outcomes[3].reason, /Connection interrupted/);
assert.equal(outcomes[0].revision, 1);
assert.equal(calls[0].headers["Idempotency-Key"], outcomes[0].id + "-1");
assert.ok(calls[0].data.html.includes("crm-receipts?open="));
assert.ok(calls[0].data.html.includes("&lt;script&gt;"));
assert.match(calls[0].data.text, /api\/unsubscribe/);
assert.deepEqual(calls[0].data.to, ["fixture@example.invalid"]);
assert.equal(
  calls[1].url,
  "https://evolution.invalid/message/sendText/temporary%20number",
);
assert.equal(calls[1].headers.apikey, "mock-evolution");
assert.equal(calls[1].headers.Authorization, undefined);
assert.equal(calls[1].data.number, "919999999999");
assert.match(calls[1].data.text, /^Special[\s\S]*api\/unsubscribe/);
assert.equal(checks, 2);
assert.ok(calls.every((c) => !c.url.includes("sendMedia")));
console.log(
  "Simulated email and WhatsApp provider acceptance, failure, timeout and authorization passed",
);
