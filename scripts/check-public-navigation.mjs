// Check the exported links patients actually see, including layouts shared by many routes.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const base = "https://www.novadiagnosticslab.com";
const html = file => readFileSync(join("out", file), "utf8");
const normalize = url => url.pathname.replace(/\/+$/, "") || "/";
const routes = new Set();
let checked = 0;

for (const file of readdirSync("out", { recursive: true })) {
  if (!file.endsWith("index.html")) continue;
  const page = html(file);
  if (!page.includes('class="nova-public"')) continue;
  const menu = page.match(/<dialog [^>]*id="nova-menu"[^>]*>([\s\S]*?)<\/dialog>/)?.[1];
  assert(menu, `Missing navigation in ${file}`);
  const seen = new Map();
  for (const [, href, label] of menu.matchAll(/<a [^>]*href="([^"]+)"[^>]*>([^<]*)/g)) {
    const url = new URL(href, base);
    if (url.origin !== base) continue;
    const route = normalize(url);
    // Two different hashes or query strings still open the same page.
    assert(!seen.has(route), `${file}: "${label}" and "${seen.get(route)}" both open ${route}`);
    seen.set(route, label);
    routes.add(route);
  }
  for (const route of ["/contact", "/pathology-lab-in-vashi", "/book", "/terms", "/reports", "/patient/login"]) {
    assert(seen.has(route), `${file}: missing ${route}`);
  }
  checked++;
}

assert(checked, "No shared public pages found");
for (const path of routes) html(join(path, "index.html"));
for (const [file, ids] of [
  ["contact/index.html", ["doctors", "book"]],
  ["terms/index.html", ["refunds-and-cancellations"]],
  ["about/index.html", ["medical-leadership"]],
]) {
  for (const id of ids) assert(html(file).includes(`id="${id}"`), `${file}: missing #${id}`);
}
console.log(`Verified ${routes.size} distinct navigation destinations on ${checked} exported pages.`);
