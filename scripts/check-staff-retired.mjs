// Never ship the previous staff application alongside the patient site.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import ts from "typescript";

for (const path of ["admin", "staff", "_retired-staff"]) {
  assert(!existsSync("out/" + path), "Retired staff routes in static export: " + path);
}
const routes = JSON.parse(readFileSync(".next/app-path-routes-manifest.json", "utf8"));
for (const route of Object.values(routes)) assert.doesNotMatch(route, /^\/(admin|staff)(\/|$)/i);
for (const file of readdirSync("out/_next/static", { recursive: true })) {
  if (file.endsWith(".js")) {
    assert(!readFileSync("out/_next/static/" + file, "utf8").includes("nova_publish_lab_report"),
      "Legacy publisher included in " + file);
  }
}
const wrangler = JSON.parse(readFileSync("wrangler.jsonc", "utf8"));
for (const path of ["/admin", "/admin/*", "/staff", "/staff/*"]) {
  assert(wrangler.assets.run_worker_first.includes(path));
}
const { outputText } = ts.transpileModule(readFileSync("worker.ts", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
});
const { default: worker } = await import("data:text/javascript;base64," + Buffer.from(outputText).toString("base64"));
const origin = "https://www.novadiagnosticslab.com";
const env = { ASSETS: { fetch: async () => new Response("public") } };
for (const path of ["/admin", "/admin/", "/admin/login/", "/admin/lab/visit/?id=private",
  "/admin/reports/upload/", "/admin/accept-invite/#private", "/staff", "/ADMIN/dashboard/",
  "/admin%2Flab%2Fvisit/", "/admin/lab/register/index.html", "/admin/unknown/?next=https://invalid.example"]) {
  for (const method of ["GET", "HEAD", "POST"]) {
    const res = await worker.fetch(new Request(origin + path, { method }), env);
    assert.equal(res.status, 303);
    assert.equal(res.headers.get("location"), "https://lab.grayeagle.tech/admin/dashboard/#");
    assert.equal(res.headers.get("referrer-policy"), "no-referrer");
    assert.match(res.headers.get("cache-control"), /no-store/);
  }
}
for (const path of ["/", "/r/?t=example", "/reports/", "/patient/login/", "/auth/callback/", "/tests/"]) {
  assert.equal(await (await worker.fetch(new Request(origin + path), env)).text(), "public");
}
console.log("Verified retired staff routes, absent report publisher and intact public routing.");
