// Use the real sender and SDK with synthetic storage, database and WhatsApp responses.
// Neither the test PDF nor any message goes to an external service.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { createClient } from "@supabase/supabase-js";

function loadSource(path, mocks = {}) {
  const exports = {};
  const { outputText } = ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  vm.runInNewContext(outputText, { exports, ...mocks });
  return exports;
}

export async function whatsappReportFixture() {
  const report = {
    id: "11111111-1111-4111-8111-111111111111",
    patient_mobile: "9000000001",
    patient_name: "Synthetic Person",
    test_name: "Sample",
    report_number: "NOVA-2099-SAMPLE",
    token: "Synthetic_only-URL-safe-0123456789",
    status: "ready",
    file_path: "test/sample.pdf",
  };
  const env = {
    SUPABASE_URL: "https://database.invalid",
    SUPABASE_SERVICE_ROLE_KEY: "test-only",
    EVOLUTION_API_URL: "https://messages.invalid",
    EVOLUTION_API_KEY: "test-only",
    EVOLUTION_INSTANCE: "test",
  };
  let handler;
  const sends = [];
  const mock = async (url, opts) => {
    const { hostname, pathname } = new URL(url);
    if (hostname === "messages.invalid") {
      const data = JSON.parse(opts.body);
      assert.equal(data.number, "91" + report.patient_mobile);
      const pdf = pathname === "/message/sendMedia/test";
      assert(pdf || pathname === "/message/sendText/test");
      sends.push(pdf ? data.caption : data.text);
      return Response.json({ ok: true });
    }
    assert.equal(hostname, "database.invalid");
    if (pathname === "/auth/v1/user") return Response.json({ id: "staff" });
    if (pathname === "/rest/v1/staff_users") return Response.json([{ id: "staff" }]);
    if (pathname === "/rest/v1/reports") return Response.json([report]);
    if (pathname === "/rest/v1/report_access_logs") return Response.json([]);
    if (pathname === "/storage/v1/object/sign/reports/test/sample.pdf")
      return Response.json({ signedURL: "/signed/test.pdf" });
    throw Error("Unexpected mock request");
  };
  loadSource("../supabase/functions/send-whatsapp/index.ts", {
    Headers,
    Response,
    fetch: mock,
    require: () => ({
      createClient: (url, key, opts) => createClient(url, key, { ...opts, global: { fetch: mock } }),
    }),
    Deno: {
      serve: (fn) => {
        handler = fn;
      },
      env: { get: (key) => env[key] },
    },
  });
  for (const withAttachment of [true, false]) {
    if (!withAttachment) report.file_path = null;
    const response = await handler(
      new Request("https://database.invalid/functions/v1/send-whatsapp", {
        method: "POST",
        headers: { Authorization: "Bearer test-session" },
        body: JSON.stringify({ action: "report", report_id: report.id }),
      }),
    );
    assert.equal(response.status, 200);
    assert.equal((await response.json()).pdf, withAttachment);
  }
  assert.equal(sends.length, 2);
  const [caption, fallback] = sends;
  const link = caption.match(/Download report:\n(https:\/\/\S+)/)?.[1];
  const { reportDownloadUrl, reportUrl } = loadSource("../src/lib/reportLinks.ts");
  const expected = "https://www.novadiagnosticslab.com/r/?t=" + report.token;
  assert.equal(reportUrl(report.token), expected);
  assert.equal(link, expected + "&dl=1");
  assert.equal(fallback, caption);
  assert.equal(reportDownloadUrl(report.token), link);
  assert(!caption.includes("/signed/"));
  return link;
}
