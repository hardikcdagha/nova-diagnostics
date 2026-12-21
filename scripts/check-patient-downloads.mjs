// Exercise the deployed handler code with the real Supabase SDK and local-only responses.
import { createClient } from "@supabase/supabase-js";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const report = {
  id: "12345678-1111-4123-8888-123456789abc",
  report_number: "PAST-01",
  patient_mobile: "",
  download_count: 0,
  max_downloads: null,
  file_path: "synthetic/sample.pdf",
  status: "ready",
};
let handle,
  allowedId = report.id,
  signatures = 0,
  privilegedReads = 0;
const env = {
  SUPABASE_URL: "https://example.invalid",
  SUPABASE_ANON_KEY: "public-test",
  SUPABASE_SERVICE_ROLE_KEY: "server-test",
};
const mockFetch = async (url, opts) => {
  const path = new URL(url);
  const auth = new Headers(opts.headers).get("authorization");
  if (path.pathname === "/rest/v1/rpc/nova_my_reports") {
    assert.equal(new Headers(opts.headers).get("apikey"), env.SUPABASE_ANON_KEY);
    assert.equal(path.searchParams.get("report_number"), "eq.PAST-01");
    const rows =
      auth === "Bearer verified-user" ? [{ id: allowedId, report_number: report.report_number }] : [];
    return Response.json(rows);
  }
  assert.equal(auth, "Bearer server-test");
  if (path.pathname === "/rest/v1/report_access_logs")
    return Response.json([], { headers: { "content-range": "*/0" } });
  if (path.pathname === "/rest/v1/reports") {
    assert(["GET", "PATCH"].includes(opts.method));
    if (opts.method === "GET") {
      assert.equal(path.searchParams.get("report_number"), "eq.PAST-01");
      privilegedReads++;
    }
    return Response.json(report);
  }
  if (path.pathname === "/storage/v1/object/sign/reports/synthetic/sample.pdf") {
    assert.equal(JSON.parse(opts.body).expiresIn, 480);
    signatures++;
    return Response.json({ signedURL: "/object/sign/reports/synthetic/sample.pdf?token=fixture" });
  }
  throw new Error("Unexpected request to " + path.pathname);
};
const source = readFileSync(
  new URL("../supabase/functions/fallback-report-lookup/index.ts", import.meta.url),
  "utf8",
);
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
vm.runInNewContext(outputText, {
  Response,
  console,
  exports: {},
  require: (name) => {
    assert.equal(name, "jsr:@supabase/supabase-js@2");
    return {
      createClient: (url, key, options = {}) =>
        createClient(url, key, {
          ...options,
          global: { ...options.global, fetch: mockFetch },
          auth: { persistSession: false, autoRefreshToken: false },
        }),
    };
  },
  Deno: {
    env: { get: (k) => env[k] },
    serve: (fn) => {
      handle = fn;
    },
  },
});
async function request(fields, expected, token = "verified-user") {
  const res = await handle(
    new Request("https://example.invalid/function", {
      method: "POST",
      headers: token ? { Authorization: "Bearer " + token } : {},
      body: JSON.stringify({ reportNumber: "PAST-01", ...fields }),
    }),
  );
  assert.equal(res.status, expected);
  assert.equal(!!(await res.json()).signedUrl, expected === 200);
}
const account = { fromAccount: true };
await request(account, 401, "");
await request({ ...account, mobile: "9000000011" }, 404, "other-user");
assert.equal(privilegedReads, 0);
await request(account, 200);
allowedId = "another-id";
await request(account, 404);
allowedId = report.id;
report.revoked_at = new Date().toISOString();
await request(account, 403);
report.revoked_at = null;
report.expires_at = "2020-01-01T00:00:00Z";
await request(account, 410);
report.expires_at = null;
report.max_downloads = 0;
await request(account, 410);
report.max_downloads = null;
report.status = "draft";
await request(account, 404);
report.status = "ready";
await request({ mobile: "" }, 400, "");
report.patient_mobile = "9000000011";
await request({ mobile: "9000000012" }, 404, "");
await request({ mobile: "+91 90000 00011" }, 200, "");
assert.equal(signatures, 2);
console.log(
  "PASS verified download without a phone, account isolation, publication, revocation, expiry, limits and guest retrieval.",
);
