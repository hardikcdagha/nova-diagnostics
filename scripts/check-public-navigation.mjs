// Check the exported links patients actually see, including layouts shared by many routes.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const base = "https://www.novadiagnosticslab.com";
const html = file => readFileSync(join("out", file), "utf8");
const normalize = url => url.pathname.replace(/\/+$/, "") || "/";
const routes = new Set();
const destinations = new Set();
let checked = 0;

for (const file of readdirSync("out", { recursive: true })) {
  if (!file.endsWith("index.html")) continue;
  const page = html(file);
  for (const [, phone] of page.matchAll(/href="https:\/\/wa\.me\/(\d+)/g)) {
    assert.equal(phone, "918169202706", "Unexpected Nova WhatsApp number on " + file);
  }
  assert(!page.includes('href="tel:+918169202706"'), "WhatsApp line used for calls on " + file);
  if (!page.includes('class="nova-public"')) continue;
  const current = new URL("/" + file.replace(/index\.html$/, ""), base);
  for (const [, href] of page.matchAll(/<a [^>]*href="([^"]+)"/g)) {
    const url = new URL(href.replaceAll("&#x27;", "'").replaceAll("&amp;", "&"), current);
    if (url.origin === base) destinations.add(url.href);
  }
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
// Body links include the test and package prefills as well as same-page anchors.
for (const href of destinations) {
  const { pathname, hash } = new URL(href);
  const target = html(join(pathname, "index.html"));
  if (hash) assert(target.includes(`id="${decodeURIComponent(hash.slice(1))}"`), `Missing anchor for ${href}`);
}
for (const [file, ids] of [
  ["contact/index.html", ["doctors", "book"]],
  ["home-sample-collection/index.html", ["book"]],
  ["upload-prescription/index.html", ["upload", "rx-file", "rx-home"]],
  ["tests/index.html", ["test-category", "directory-query"]],
  ["terms/index.html", ["refunds-and-cancellations"]],
  ["about/index.html", ["medical-leadership"]],
]) {
  for (const id of ids) assert(html(file).includes(`id="${id}"`), `${file}: missing #${id}`);
}
console.log(`Verified ${routes.size} menu destinations and ${destinations.size} internal links on ${checked} exported pages.`);

const homeCollection = html("home-sample-collection/index.html");
assert(html("contact/index.html").includes('href="tel:+918433706778"'));
assert(html("rates/index.html").includes('href="https://wa.me/918169202706?text='));
assert(html("patient-navigation.js").includes('"918169202706"'));
if (!homeCollection.includes('href="/book/?visit=home"') || homeCollection.includes('id="hc-time"')) throw Error("Home collection needs to use the shared checkout");
