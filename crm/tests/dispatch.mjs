import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
const template = {
  name: "test",
  language: "en",
  body: "Special",
  purpose: "Marketing",
};
const config = {
  SUPABASE_URL: "https://fixture.invalid",
  SUPABASE_SERVICE_ROLE_KEY: "synthetic",
  RESEND_API_KEY: "mock",
  WHATSAPP_PHONE_NUMBER_ID: "fixture",
  WHATSAPP_ACCESS_TOKEN: "mock",
  CRM_WHATSAPP_TEMPLATES: JSON.stringify([template]),
};
let handler;
globalThis.Deno = {
  env: { get: (k) => config[k] },
  serve: (f) => (handler = f),
};
const jobs = ["Email", "WhatsApp", "Email", "WhatsApp"].map((channel) => ({
  id: randomUUID(),
  channel,
  template,
  subject: "Offer",
  body: "Special",
  token: randomUUID(),
  destination: channel === "Email" ? "fixture@example.invalid" : "919999999999",
}));
const states = [],
  calls = [];
globalThis.fetch = async (url, opts) => {
  const data = JSON.parse(opts.body);
  if (url.startsWith(config.SUPABASE_URL)) {
    const { action, args } = data;
    if (args.secret !== "mock") return new Response(null, { status: 403 });
    if (action === "ready") assert.deepEqual(args.templates, [template]);
    if (action === "claim") return Response.json(jobs.shift() || null);
    if (action === "finish") states.push(args.state);
    return Response.json(true);
  }
  calls.push({ url, data });
  if (calls.length === 3) return new Response(null, { status: 400 });
  if (calls.length === 4) throw Error("timeout");
  return Response.json({ id: "mail", messages: [{ id: "wa" }] });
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
assert.equal((await run("mock")).status, 204);
assert.deepEqual(states, ["accepted", "accepted", "failed", "unknown"]);
assert.match(calls[0].data.text, /api\/unsubscribe/);
assert.deepEqual(calls[0].data.to, ["fixture@example.invalid"]);
assert.equal(calls[1].data.template.name, "test");
assert.equal(calls[1].data.to, "919999999999");
console.log(
  "Simulated email and WhatsApp provider acceptance, failure, timeout and authorization passed",
);
