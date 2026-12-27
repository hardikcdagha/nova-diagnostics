// The homepage has its own Worker. Keep its navigation on the same origin as
// checkout, without pulling React, the tour or an auth refresh into the other app.
import env from "@next/env";
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { regularFrom } from "../src/lib/christmas.mjs";
env.loadEnvConfig(process.cwd());
const { SUPABASE_URL: endpoint, SUPABASE_ANON_KEY: publicKey, NOVA_CLINIC: clinic } = await import("./public-config.cjs");
if (!endpoint || !publicKey) throw Error("Missing public app configuration.");
// Keep the standalone cinematic homepage and the public app on one WhatsApp number.
const whatsapp = readFileSync("src/config/site.ts", "utf8").match(/whatsappNumber:\s*"(91[6-9]\d{9})"/)?.[1];
if (!whatsapp) throw Error("Missing Nova WhatsApp destination");
function navigation(endpoint, key, schema, whatsapp) {
  for (const link of document.querySelectorAll('a[data-to="wa"], a[href^="https://wa.me/"]')) {
    const url = new URL(link.href);
    if (url.origin === "https://wa.me") {
      url.pathname = "/" + whatsapp;
      link.href = url.href;
    }
  }
  const menu = document.querySelector(".mast .aux .menu");
  if (!menu || document.querySelector("#home-cart")) return;
  document.querySelector(".mast .aux [data-to=lookup]")?.remove();
  const logins = document.querySelectorAll("a[data-to=login]");
  const saved = document.querySelector("#drawer [data-to=lookup]");
  const reportButton = document.querySelector("a.report-access");
  const hint = reportButton?.previousElementSibling;
  const guestHint = hint?.textContent;
  const css = document.createElement("style");
  css.textContent = `
    .mast .aux .account-glyph{display:none}
    .mast .aux #home-cart{display:flex;gap:4px;min-height:44px;align-items:center}
    #home-cart b{color:#281820;background:#f8b69e;display:grid;place-items:center;border-radius:1rem;font-size:13px;min-width:20px;padding:2px;line-height:16px}
    #home-cart b:empty{display:none}
    @media(max-width:1050px){.mast .aux .home-secondary{display:none}}
    @media(max-width:760px){
      .mast .aux .account-text,.mast .aux .cart-text{display:none}
      .mast .aux .account-glyph{display:block}
      .mast .aux #home-account,.mast .aux #home-cart,.mast .aux button.menu{justify-content:center;padding-inline:7px;min-width:44px}
      .mast .aux #home-find{display:flex;align-items:center;justify-content:center;min-width:44px;padding:0}
    }
    @media(max-width:374px){.mast .aux button.menu{font-size:0;gap:0}.mast .aux button.menu i{display:block;width:17px;height:7px}}
  `;
  document.head.append(css);
  const icon = (path) =>
    '<svg aria-hidden="true" width="20" height="20" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" stroke-width="1.8" viewBox="0 0 24 24">' +
    path +
    "</svg>";
  const insert = (url, content, anchor = menu) => {
    const a = document.createElement("a");
    a.href = url;
    a.innerHTML = content;
    anchor.before(a);
    return a;
  };
  const tests = document.querySelector(".mast .aux [data-to=tests]");
  tests.id = "home-find";
  tests.setAttribute("aria-label", "Find a test");
  tests.innerHTML =
    '<span class="account-glyph">' +
    icon('<circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/>') +
    '</span><span class="account-text">Find a test</span>';
  insert("/packages/", "Packages").className = "home-secondary";
  const bookings = insert("/patient/bookings/", "My bookings");
  bookings.className = "home-secondary";
  if (saved) insert("/rates/", "Rates · दरपत्रक · शुल्क", saved);
  const drawerBookings = saved && insert("/patient/bookings/", "My bookings", saved);
  const receipt = saved && insert("/reports/", "Find a report with a number", saved);
  const account = insert(
    "/patient/login/",
    '<span class="account-glyph">' +
      icon('<circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 6 0 0 1 16 0v2"/>') +
      '</span><span class="account-text"></span>',
  );
  account.id = "home-account";
  const cart = insert(
    "/book/?cart=1",
    icon('<path d="M2 3h3l3 13h11l3-9H6"/><circle cx="10" cy="20" r="1"/><circle cx="18" cy="20" r="1"/>') +
      '<span class="cart-text">Cart</span><b></b>',
  );
  cart.id = "home-cart";
  const badge = cart.querySelector("b");
  menu.setAttribute("aria-label", "Menu");
  let revision = 0;
  function showCount(n) {
    badge.textContent = n;
    cart.setAttribute("aria-label", n === "" ? "Cart" : "Cart, " + n + (n === 1 ? " item" : " items"));
  }
  async function update() {
    const request = ++revision;
    let session, token;
    try {
      session = JSON.parse(localStorage.getItem("nova-patient-auth"));
      token = localStorage.getItem("nova.guestCart");
    } catch {}
    const signed = !!session?.access_token;
    const label = signed ? "My account" : "Sign in";
    account.setAttribute("aria-label", label);
    account.querySelector(".account-text").textContent = label;
    account.href = signed ? "/patient/account/" : "/patient/login/";
    bookings.style.display = signed ? "" : "none";
    for (const link of document.querySelectorAll("a[data-to=lookup]")) {
      link.href = signed ? "/patient/dashboard/" : "/reports/";
    }
    if (drawerBookings && receipt) {
      if (signed) {
        saved.before(drawerBookings);
        saved.after(receipt);
      } else {
        drawerBookings.remove();
        receipt.remove();
      }
    }
    if (hint?.tagName === "P") hint.textContent = signed ? "View reports saved in your account." : guestHint;
    if (reportButton?.firstChild?.nodeType === Node.TEXT_NODE)
      reportButton.firstChild.textContent = signed ? "My reports " : "Find my report ";
    for (const login of logins) {
      login.href = account.href;
      login.textContent = label;
    }
    if (saved) {
      saved.textContent = signed ? "My reports" : "Find a report";
    }
    showCount("");
    if (!signed && !token) {
      showCount(0);
      return;
    }
    try {
      const result = await fetch(endpoint + "/rest/v1/rpc/nova_cart_size", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          apikey: key,
          ...(schema && { "content-profile": schema }),
          Authorization: "Bearer " + (session?.access_token || key),
        },
        body: JSON.stringify({ token: token || null }),
        cache: "no-store",
        referrerPolicy: "no-referrer",
      });
      if (!result.ok) return;
      const n = await result.json();
      if (request === revision && Number.isInteger(n)) showCount(n);
    } catch {
      /* The cart link remains usable if the count is offline. */
    }
  }
  update();
  addEventListener("pageshow", (e) => {
    if (e.persisted) update();
  });
  addEventListener("storage", (e) => {
    if (!e.key || e.key === "nova-patient-auth" || e.key === "nova.guestCart") update();
  });
  if (typeof BroadcastChannel !== "undefined") new BroadcastChannel("nova-cart-sync").onmessage = update;
}
// The cinematic homepage is outside Next. Load the same display and cutoff
// there without making navigation or the tour depend on the decorations.
copyFileSync("src/lib/christmas.mjs", "out/christmas.mjs");
writeFileSync(
  "out/patient-navigation.js",
  "(" + navigation.toString() + ")(" + [endpoint, publicKey, clinic ? "clinic_" + clinic : null, whatsapp].map(value => JSON.stringify(value)).join(",") + ");\n" +
  `if (Date.now() < ${regularFrom} && document.body.dataset.page === "home") {
    import("/christmas.mjs").then(({ mountChristmas }) =>
      mountChristmas(document.querySelector("footer .legal"), document.querySelector("#journey .scene.lead"))
    ).catch(() => {});
  }\n`,
);
