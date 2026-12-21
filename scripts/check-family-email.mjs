// Exercise the actual handler with synthetic sessions, RPC responses and an in-memory mailbox.
import { createClient } from "@supabase/supabase-js";
import assert from "node:assert/strict";
import { createHash, randomUUID, webcrypto as crypto } from "node:crypto";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const owner = randomUUID(),
  member = randomUUID(),
  receiving = "family@example.invalid",
  requester = "viewer@example.invalid";
let handle,
  mail,
  stored,
  failure = false,
  calls = 0;
const env = {
  SUPABASE_URL: "https://example.invalid",
  SUPABASE_ANON_KEY: "client",
  SUPABASE_SERVICE_ROLE_KEY: "server",
  RESEND_API_KEY: "mail-test",
};
const mockFetch = async (url, opts) => {
  const path = new URL(url),
    auth = new Headers(opts.headers).get("authorization");
  if (path.hostname === "api.resend.com" && path.pathname === "/emails") {
    assert.equal(auth, "Bearer mail-test");
    if (failure) return Response.json({}, { status: 503 });
    mail = JSON.parse(opts.body);
    return Response.json({ id: randomUUID() });
  }
  assert.equal(path.hostname, "example.invalid");
  if (path.pathname === "/auth/v1/user") {
    if (auth !== "Bearer test-token") return Response.json({ message: "unauthorized" }, { status: 401 });
    return Response.json({ id: owner, email_confirmed_at: new Date().toISOString(), email: requester });
  }
  assert.equal(path.pathname, "/rest/v1/rpc/nova_family_decision");
  assert.equal(auth, "Bearer server");
  const args = JSON.parse(opts.body);
  calls++;
  if (args.op === "request") {
    assert.equal(args.account, owner);
    assert.equal(args.member, member);
    stored = args.digest;
    return Response.json({ state: "send", to: receiving, requester });
  }
  assert.equal(args.digest, stored);
  if (args.op === "failed") {
    stored = null;
    return Response.json({ state: "failed" });
  }
  assert.equal(args.account, null);
  assert.equal(args.member, null);
  return Response.json({ state: args.op === "review" ? "pending" : "approved", requester });
};
const source = readFileSync(
  new URL("../supabase/functions/family-report-access/index.ts", import.meta.url),
  "utf8",
);
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
vm.runInNewContext(outputText, {
  Response,
  TextEncoder,
  crypto,
  AbortSignal,
  fetch: mockFetch,
  exports: {},
  require: () => ({
    createClient: (url, key, options) => createClient(url, key, { ...options, global: { fetch: mockFetch } }),
  }),
  Deno: {
    env: { get: (key) => env[key] },
    serve: (fn) => {
      handle = fn;
    },
  },
});
const invoke = async (payload, auth = "") =>
  handle(
    new Request("https://example.invalid", {
      method: "POST",
      headers: { authorization: auth },
      body: JSON.stringify(payload),
    }),
  );
for (const op of ["request", "remove"])
  assert.equal((await invoke({ op, member }, "Bearer invalid")).status, 401);
assert.equal((await invoke({ op: "failed" })).status, 400);
assert.equal((await (await invoke({ op: "approve", token: "invalid" })).json()).state, "invalid");
assert.equal(calls, 0);
const send = () =>
  invoke(
    { op: "request", member, account: randomUUID(), to: "injected@example.invalid", token: "a".repeat(64) },
    "Bearer test-token",
  );
assert.deepEqual(await (await send()).json(), { state: "pending" });
assert.deepEqual(mail.to, [receiving]);
assert(mail.text.includes(requester));
assert.match(mail.text, /past and future/);
assert.match(mail.text, /stop sharing/);
const token = mail.text.match(/https:\/\/www\.novadiagnosticslab\.com\/patient\/share\/#([0-9a-f]{64})/)[1];
assert.equal(stored, createHash("sha256").update(token).digest("hex"));
assert.notEqual(token, "a".repeat(64));
assert.deepEqual(await (await invoke({ op: "review", token, member })).json(), {
  state: "pending",
  requester,
});
assert.deepEqual(await (await invoke({ op: "approve", token })).json(), { state: "approved", requester });
failure = true;
assert.deepEqual(await (await send()).json(), { state: "failed" });
assert.equal(stored, null);
console.log(
  "PASS verified requester, server-only address, approval link, token digest, reject unexpected operations and invalidate on delivery failure.",
);
