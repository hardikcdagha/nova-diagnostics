// Run after npm run build with Playwright installed. All staff calls, including
// saves, go to in-memory fixtures. No network requests reach the database.
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { resolve } from "node:path";
const { chromium, webkit } = createRequire(import.meta.url)("playwright");

const stamp = "2026-01-10T12:00:00Z";
const patient = {
  id: "chart",
  full_name: "Sample Patient",
  gender: "female",
  mobile: "9000000001",
  age: 30,
  created_at: stamp,
};
const profile = {
  ...patient,
  id: "10000000-1234-1234-1234-123456789012",
  full_name: "Online Patient",
  mobile: "9000000002",
  email: "online@example.invalid",
  online: true,
};
const visit = {
  id: "visit",
  lab_no: "DEMO-1",
  patient_id: patient.id,
  patient_name: patient.full_name,
  sex: patient.gender,
  age_years: 30,
  mobile: patient.mobile,
  visit_date: stamp.slice(0, 10),
  created_at: stamp,
  status: "collected",
  collected_at: stamp,
};
const tests = [
  { id: "cbc", code: "CBC", name: "Complete blood count", price_inr: 200, is_active: true },
  { id: "hcv", code: "HCV", name: "Anti-HCV", price_inr: 400, is_active: true },
];
const parameters = [
  ["count", [], "numeric"],
  ["PS_WBC", ["Normal", "Leucocytosis"]],
  ["PS_RBC", ["Normal", "Hypo(+)"]],
  ["PS_PLT", ["Adequate", "Reduced"]],
  ["HIV", ["Non-reactive", "Reactive"]],
  ["HBSAG", ["Non-reactive", "Reactive"]],
  ["HCV", ["Non-reactive", "Reactive"]],
  ["custom", ["", "-", "Second", "First"]],
  ["manual", ["Low", "High"]],
  ["verified", ["Absent", "Present"]],
  ["memo", [], "memo"],
  ["PLT", [], "numeric"],
].map(([code, options, result_type = "option"]) => ({ id: code, code, name: code, options, result_type, decimals: 0 }));

async function fixture(engine, executablePath) {
  const browser = await engine.launch({ headless: true, executablePath });
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 768 }, reducedMotion: "reduce" });
    page.setDefaultTimeout(4500);
    const writes = [];
    const results = parameters.map(({ code }, position) => ({
      id: code,
      visit_test_id: "line",
      visit_id: visit.id,
      parameter_id: code,
      position,
      status: code === "verified" ? "verified" : "pending",
      value_text: code === "verified" ? "Present" : null,
    }));
    await page.addInitScript(() => {
      localStorage.setItem(
        "nova-staff-auth",
        JSON.stringify({
          access_token: "local-only",
          refresh_token: "local-only",
          expires_at: Math.floor(Date.now() / 1000) + 3600,
          user: { id: "staff", email: "staff@example.invalid" },
        }),
      );
    });
    await page.route("**/*", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const path = url.pathname;
      if (url.origin === "http://localhost") {
        return route.fulfill({ path: resolve("out", "." + path + (path.endsWith("/") ? "index.html" : "")) });
      }
      if (!path.startsWith("/rest/v1/")) return route.abort();
      const reply = (json) => route.fulfill({ json, headers: { "access-control-allow-origin": "*" } });
      const key = path.split("/").at(-1);
      const query = url.searchParams;
      if (request.method() === "HEAD") return route.fulfill({ status: 200 });
      if (key === "nova_directory") {
        const { term, profile_key } = request.postDataJSON();
        return reply(profile_key === profile.id || /online/i.test(term) ? [profile] : []);
      }
      if (key === "lab_peek_lab_no") return reply(null);
      if (key === "staff_portal_seen") return route.fulfill({ status: 204 });
      if (request.method() !== "GET") {
        writes.push({ key, data: request.postDataJSON() });
        return reply(key === "lab_register_visit" ? { visit_id: "fixture", lab_no: "DEMO-2" } : []);
      }
      if (key === "lab_visits") {
        if (query.get("id") === "eq.visit" || query.get("mobile")?.includes("9000")) return reply([visit]);
        return reply([]);
      }
      if (key === "patients") return reply(query.get("id") || /sample/i.test(query.get("or")) ? [patient] : []);
      const tables = {
        staff_users: [{ id: "staff", role: "staff" }],
        lab_tests: tests,
        lab_parameters: parameters,
        lab_results: results,
        lab_visit_tests: [{ id: "line", test_id: "cbc", test_name: "Sample results", position: 0, status: "ordered" }],
      };
      return reply(tables[key] ?? []);
    });
    const field = (id) => page.locator("#rg-" + id);
    const checkCBC = async () => {
      assert.equal(
        await page.getByRole("checkbox", { name: /Complete blood count/ }).isChecked(),
        true,
        "CBC should stay selected",
      );
      assert.equal(await field("price-cbc").inputValue(), "185");
    };
    await page.goto("http://localhost/admin/lab/register/");
    await field("tests").fill("cbc");
    await field("tests").press("Enter");
    await field("price-cbc").fill("185");
    await field("name").fill("New Patient");
    await field("name").press("Tab");
    await checkCBC();
    await field("name").fill("Sample");
    await page.getByRole("option", { name: /Sample Patient/ }).click();
    await page.waitForFunction(() => document.querySelector("#rg-mobile")?.value === "9000000001");
    await checkCBC();
    console.log(engine.name(), "manual and saved patient keep CBC and edited price");
    await page.getByRole("checkbox", { name: /Anti-HCV/ }).click();
    // The reordered checkbox regains focus on the next frame.
    await page.waitForFunction(() => document.activeElement === document.querySelector("#rg-test-hcv input"));
    await field("name").fill("Online");
    await page.getByRole("option", { name: /Online Patient/ }).waitFor();
    await field("name").press("ArrowDown");
    await field("name").press("Enter");
    await page.waitForFunction(() => document.querySelector("#rg-mobile")?.value === "9000000002");
    await checkCBC();
    assert.equal(await field("price-hcv").inputValue(), "400");
    await field("next").click();
    await page.getByText("No tests selected yet").waitFor();
    const order = writes.find((x) => x.key === "lab_register_visit").data.p;
    assert.deepEqual(order.tests, [
      { test_id: "cbc", price_inr: 185 },
      { test_id: "hcv", price_inr: 400 },
    ]);
    assert.equal(order.online_profile_id, profile.id);
    assert.equal(order.patient_id, null);
    await page.getByRole("checkbox", { name: /Complete blood count/ }).click();
    await page.waitForFunction(() => document.activeElement === document.querySelector("#rg-test-cbc input"));
    await field("mobile").fill("9000");
    await page.getByRole("option", { name: /Sample Patient/ }).click();
    await page.waitForFunction(() => document.querySelector("#rg-name")?.value === "Sample Patient");
    assert.equal(await field("price-cbc").inputValue(), "200");
    await page.getByRole("button", { name: "Clear form" }).click();
    await page.getByRole("button", { name: "Clear form" }).last().click();
    await page.getByText("No tests selected yet").waitFor();
    console.log(engine.name(), "online profile, mobile suggestion, mock submit, next patient and clear");

    writes.length = 0;
    await page.goto("http://localhost/admin/lab/visit/?id=visit");
    const row = (code) => page.locator("#res-" + code);
    const shown = (code) => row(code).locator("span").first().innerText();
    const focused = () => page.evaluate(() => document.activeElement.id);
    await row("count").press("Enter");
    assert.equal(await focused(), "res-PS_WBC");
    await page.keyboard.down("Shift");
    await page.keyboard.down("Enter");
    await page.keyboard.down("Enter"); // auto-repeat must not fill the next row
    await page.keyboard.up("Enter");
    await page.keyboard.up("Shift");
    assert.equal(await shown("PS_WBC"), "Normal");
    assert.equal(await focused(), "res-PS_RBC");
    assert.equal(await shown("PS_RBC"), "-");
    for (const [code, expected] of [
      ["PS_RBC", "Normal"],
      ["PS_PLT", "Adequate"],
      ["HIV", "Non-reactive"],
      ["HBSAG", "Non-reactive"],
      ["HCV", "Non-reactive"],
      ["custom", "Second"],
    ]) {
      assert.equal(await focused(), "res-" + code);
      await row(code).click();
      await page.getByRole("listbox").waitFor();
      const box = await row(code).boundingBox();
      const menu = await page.getByRole("listbox").boundingBox();
      assert.ok(Math.abs(menu.x - box.x) <= 1 && menu.y >= 0 && menu.y + menu.height <= 768);
      await page.keyboard.press("Shift+Enter");
      assert.equal(await shown(code), expected);
      assert.equal(await page.getByRole("listbox").count(), 0);
    }
    await row("HIV").click();
    await page.getByRole("option", { name: "Reactive", exact: true }).click();
    await row("HIV").press("Shift+Enter");
    assert.equal(await shown("HIV"), "Reactive");
    await row("manual").press("Control+Shift+Enter");
    assert.equal(await shown("manual"), "-");
    await row("manual").press("Space");
    await page.getByRole("listbox").waitFor();
    await page.keyboard.press("Escape");
    assert.equal(await shown("manual"), "-");
    await row("manual").press("Space");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    assert.equal(await shown("manual"), "Low");
    await row("manual").press("h");
    assert.equal(await shown("manual"), "High");
    await row("manual").press("Enter");
    assert.equal(await focused(), "res-memo");
    await row("memo").press("Shift+Enter");
    assert.equal(await row("memo").inputValue(), "\n");
    await row("memo").fill("");
    assert.equal(await row("verified").inputValue(), "Present");
    assert.equal(await row("count").inputValue(), "");
    assert.equal(writes.length, 0);
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.waitForFunction(
      () => !document.body.innerText.includes("unsaved") && document.body.innerText.includes("Saved"),
    );
    const saved = writes.filter((x) => x.key === "lab_results").map((x) => x.data);
    assert.deepEqual(
      saved.map((x) => x.value_text).sort(),
      ["Normal", "Normal", "Adequate", "Reactive", "Non-reactive", "Non-reactive", "Second", "High"].sort(),
    );
    assert.ok(saved.every((x) => x.status === "entered"));
    console.log(
      engine.name(),
      "focused and expanded shortcuts, repeat, catalogue order, protected values and no automatic writes",
    );

    // The platelet count shows Indian commas while it is typed; the plain number is saved.
    writes.length = 0;
    const plt = row("PLT");
    const at = () => plt.evaluate((el) => [el.value, el.selectionStart]);
    const put = (n) => plt.evaluate((el, n) => el.setSelectionRange(n, n), n);
    await plt.click();
    const seen = [];
    for (const digit of "200000") {
      await page.keyboard.press(digit);
      seen.push(await plt.inputValue());
    }
    assert.deepEqual(seen, ["2", "20", "200", "2,000", "20,000", "2,00,000"]);
    await page.keyboard.press("Backspace");
    assert.deepEqual(await at(), ["20,000", 6]);
    await page.keyboard.press("0");
    await put(1);
    await page.keyboard.press("5"); // in the middle: the cursor stays after the new digit
    assert.deepEqual(await at(), ["25,00,000", 2]);
    await page.keyboard.press("7");
    assert.deepEqual(await at(), ["2,57,00,000", 4]);
    await page.keyboard.press("Backspace");
    await page.keyboard.press("Backspace");
    assert.deepEqual(await at(), ["2,00,000", 1]);
    await put(2);
    await page.keyboard.press("Backspace"); // just after a comma: takes the digit before it
    assert.deepEqual(await at(), ["00,000", 0]);
    await page.keyboard.press("2");
    await put(1);
    await page.keyboard.press("Delete"); // just before a comma: takes the digit after it
    assert.deepEqual(await at(), ["20,000", 1]);
    await page.keyboard.press("0");
    await page.keyboard.press(","); // a comma typed by hand changes nothing
    assert.deepEqual(await at(), ["2,00,000", 3]);
    await plt.fill("Clumped, adequate");
    assert.equal(await plt.inputValue(), "Clumped, adequate");
    await plt.fill("1,75,000");
    assert.equal(await plt.inputValue(), "1,75,000");
    await row("count").fill("200000");
    assert.equal(await row("count").inputValue(), "200000", "other results stay as typed");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.waitForFunction(() => !document.body.innerText.includes("unsaved") && document.body.innerText.includes("Saved"));
    const count = writes.find((x) => x.key === "lab_results" && x.data.value_num === 175000)?.data;
    assert.equal(count?.value_text, null);
    assert.equal(count?.status, "entered");
    console.log(engine.name(), "platelet commas while typing, editing and pasting; plain number saved");
  } finally {
    await browser.close();
  }
}

await fixture(chromium, process.env.CHROMIUM_PATH);
await fixture(webkit, process.env.WEBKIT_PATH);
