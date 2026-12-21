import assert from "node:assert/strict";
import worker from "../worker.mjs";
const origin = "https://crm.novadiagnosticslab.com";
const input = (path, headers = {}, body = {}) =>
  new Request(origin + path, {
    method: "POST",
    headers: {
      origin,
      authorization: "Bearer simulated",
      "content-type": "application/json",
      ...headers,
    },
    body: JSON.stringify(body),
  });
let active = false,
  dispatched = 0;
const ai = {
  AI: {
    run: async (_, opts) => {
      assert(!JSON.stringify(opts).includes("fixture-name"));
      return { response: "Fixture" };
    },
  },
};
const real = globalThis.fetch;
try {
  globalThis.fetch = async (url, o) => {
    assert(url.startsWith("https://ciljgpxxlbowiicopmdk.supabase.co/"));
    assert.equal(o.headers.authorization, "Bearer simulated");
    if (url.endsWith("crm_access")) {
      const args = JSON.parse(o.body);
      assert.equal(args.org, "nova");
      return Response.json(active && !args.privileged);
    }
    assert.equal(url.endsWith("/send-staff-email"), true);
    dispatched++;
    return Response.json({ success: true });
  };
  const email = "/functions/v1/send-staff-email";
  for (const [path, headers, status] of [
    [email, { origin: "https://untrusted.invalid" }, 403],
    [email, { authorization: "" }, 401],
    ["/functions/v1/unknown", {}, 404],
    [email, {}, 403],
    ["/api/assistant", {}, 403],
  ]) {
    assert.equal((await worker.fetch(input(path, headers), ai)).status, status);
  }
  active = true;
  assert.equal(
    (await worker.fetch(input("/functions/v1/manage-staff"), ai)).status,
    403,
  );
  assert.equal(
    (await worker.fetch(input("/api/assistant", {}, { intent: "other" }), ai))
      .status,
    422,
  );
  assert.deepEqual(
    await (
      await worker.fetch(
        input(
          "/api/assistant",
          {},
          { intent: "feedback", patient: "fixture-name" },
        ),
        ai,
      )
    ).json(),
    { draft: "Fixture" },
  );
  assert.equal((await worker.fetch(input(email), ai)).status, 200);
  assert.equal(dispatched, 1);
  console.log(
    "Worker roles, origins, routes, AI input isolation and email relay OK",
  );
} finally {
  globalThis.fetch = real;
}
