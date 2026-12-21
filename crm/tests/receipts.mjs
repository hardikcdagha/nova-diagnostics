import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
const env = {
  SUPABASE_URL: "https://db.invalid",
  SUPABASE_SERVICE_ROLE_KEY: "service",
  EVOLUTION_API_URL: "https://wa.invalid",
  EVOLUTION_INSTANCE: "fixture",
  EVOLUTION_API_KEY: "wa",
  RESEND_API_KEY: "mail",
};
let handler, opened;
globalThis.Deno = { env: { get: (k) => env[k] }, serve: (h) => (handler = h) };
const outcomes = [];
const jobs = [
  "delivered",
  "bounced",
  "opened",
  "mismatch",
  "READ",
  "DELIVERY_ACK",
  "SERVER_ACK",
  "wrong",
  "timeout",
  "incoming",
].map((provider_id, i) => ({
  provider_id,
  id: randomUUID(),
  revision: 1,
  channel: i < 4 ? "Email" : "WhatsApp",
}));
globalThis.fetch = async (url, opts) => {
  if (url.startsWith(env.SUPABASE_URL)) {
    const { action, args } = JSON.parse(opts.body);
    if (action === "open") {
      opened = args.key;
      return Response.json(true);
    }
    if (args.secret !== "test") return new Response(null, { status: 403 });
    if (action === "poll") return Response.json(jobs);
    assert.equal(action, "record");
    outcomes.push(args.event);
    return Response.json(true);
  }
  if (url.startsWith("https://api.resend.com/emails/")) {
    assert.equal(opts.method, "GET");
    const id = url.split("/").pop();
    return Response.json({
      id: id === "mismatch" ? "other" : id,
      last_event: id,
    });
  }
  assert.equal(url, "https://wa.invalid/chat/findMessages/fixture");
  const query = JSON.parse(opts.body);
  assert.equal(query.offset, 1);
  const id = query.where.key.id;
  if (id === "timeout") throw Error("timeout");
  return Response.json({
    messages: {
      records: [
        {
          key: { id: id === "wrong" ? "other" : id, fromMe: id !== "incoming" },
          MessageUpdate: [{ status: id }],
        },
      ],
    },
  });
};
await import("../../supabase/functions/crm-receipts/index.js");
const run = (secret) =>
  handler(
    new Request("https://fixture.invalid", {
      method: "POST",
      headers: { "x-crm-dispatch": secret },
    }),
  );
assert.equal((await run("bad")).status, 403);
assert.equal((await run("test")).status, 204);
assert.deepEqual(outcomes, [
  "delivered",
  "bounced",
  "opened",
  "unavailable",
  "read",
  "delivered",
  "waiting",
  "unavailable",
  "unavailable",
  "unavailable",
]);
const token = randomUUID();
const img = await handler(
  new Request("https://fixture.invalid/?open=" + token),
);
assert.equal(img.headers.get("content-type"), "image/gif");
assert.equal(opened, token);
assert.equal(
  (await handler(new Request("https://fixture.invalid/?open=bad"))).status,
  403,
);
console.log(
  "Receipt polling, message identity, failures and campaign open image passed",
);
