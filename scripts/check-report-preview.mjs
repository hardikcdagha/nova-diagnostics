// With Playwright and its browsers installed, serve the exported out/ directory
// and run node scripts/check-report-preview.mjs http://127.0.0.1:8876
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { whatsappReportFixture } from "./whatsapp-report-fixture.mjs";
import { PDFDocument } from "pdf-lib";
const { chromium, webkit } = createRequire(import.meta.url)("playwright");
const base = new URL(process.argv[2] ?? "http://127.0.0.1:8876").origin;
(async () => {
  const whatsapp = new URL(await whatsappReportFixture());
  console.log("PASS WhatsApp PDF caption, text fallback and copied message use the direct download link");
  for (const [w, h, engine] of [
    [1440, 900, chromium],
    [390, 844, webkit],
  ]) {
    const b = await engine.launch({
      headless: true,
      executablePath: engine === webkit ? process.env.WEBKIT_PATH : process.env.CHROMIUM_PATH,
    });
    try {
      const p = await b.newPage({
        viewport: { width: w, height: h },
        isMobile: engine === webkit,
        hasTouch: engine === webkit,
        acceptDownloads: true,
      });
      p.setDefaultTimeout(8000);
      const go = (path) => p.goto(base + path, { waitUntil: "domcontentloaded" });
      const meta = {
        reportNumber: "NOVA-2099-SAMPLE",
        patientName: "Synthetic Person",
        testName: "Sample",
        reportDate: "2026-10-15",
        signedUrl: "https://example.invalid/synthetic.pdf",
      };
      const doc = await PDFDocument.create();
      doc.addPage().drawText("Synthetic report", { x: 100, y: 300, size: 40 });
      doc.addPage().drawText("Second synthetic page", { x: 100, y: 300, size: 40 });
      const bytes = Buffer.from(await doc.save());

      await p.addInitScript(
        ({ meta, data }) => {
          window.counted = 0;
          window.fetches = 0;
          const original = window.fetch;
          window.fetch = (url, opts) => {
            if (String(url).includes("action=download")) window.counted++;
            if (String(url).includes("synthetic.pdf")) window.fetches++;
            if (String(url).includes("synthetic.pdf"))
              return Promise.resolve(
                new Response(
                  Uint8Array.from(atob(data), (c) => c.charCodeAt(0)),
                  { headers: { "Content-Type": "application/pdf" } },
                ),
              );
            if (/verify-report-token|fallback-report-lookup/.test(url))
              return Promise.resolve(
                Response.json(String(opts.body).includes("revoked-sample") ? { error: "revoked" } : meta),
              );
            if (/supabase/.test(url)) return Promise.resolve(Response.json([]));
            return original(url, opts);
          };
        },
        { meta, data: bytes.toString("base64") },
      );
      const checkPdf = async (label, blocked = false, directPath = "") => {
        const auto = Boolean(directPath);
        let before = auto ? 0 : await p.evaluate(() => window.fetches);
        if (blocked) await p.evaluate(() => (window.open = () => null));
        const start = blocked || auto ? Promise.resolve(p) : p.waitForEvent("popup");
        let downloads = [];
        const collect = (dl) => downloads.push(dl);
        p.on("download", collect);
        if (!blocked && !auto) p.once("popup", (t) => t.on("download", collect));
        if (auto) await go(directPath);
        else await p.getByRole("button", { name: label, exact: true }).first().click();
        const tab = await start;
        const view = blocked || auto ? p.frameLocator("dialog iframe") : tab;
        const canvas = view.locator("canvas");
        await canvas.waitFor({ state: "visible", timeout: 5800 });
        assert(
          await canvas.evaluate((c) => {
            const img = c.getContext("2d").getImageData(0, 0, c.width, c.height);
            return img.data.some((z, i) => i % 4 === 0 && z < 80);
          }),
        );
        await view.locator("#next").click();
        await view.getByText("2 / 2", { exact: true }).waitFor();
        assert.equal(await view.locator("html").evaluate((x) => x.scrollWidth - x.clientWidth), 0);

        assert.equal((await p.evaluate(() => window.fetches)) - before, 1);
        assert.equal(downloads.length, 1, "download event count");
        assert.match(downloads[0].suggestedFilename(), /^Nova-Diagnostics-.*\.pdf$/);
        const chunks = [];
        for await (const chunk of await downloads[0].createReadStream()) chunks.push(chunk);
        assert.equal(Buffer.compare(bytes, Buffer.concat(chunks)), 0);
        await view.locator("#close").click();
        p.off("download", collect);
        console.log(
          "PASS",
          w,
          label,
          auto ? "direct link" : blocked ? "popup blocked" : "new tab",
          "2 rendered pages and one exact saved copy",
        );
      };
      await go("/r/?t=synthetic-link");
      await checkPdf("Download report");
      assert.equal(await p.evaluate(() => window.counted), 1);
      await checkPdf("Download report", true);
      assert.equal(await p.evaluate(() => window.counted), 2);
      await checkPdf("Email", false, "/r/?t=synthetic-link&dl=1");
      assert.equal(await p.evaluate(() => window.counted), 1);
      await checkPdf("WhatsApp", false, whatsapp.pathname + whatsapp.search);
      assert.equal(await p.evaluate(() => window.counted), 1);
      await go("/reports/");
      await p.locator("#lookup-number").fill(meta.reportNumber);
      await p.locator("#lookup-mobile").fill("9000000001");
      await p.getByRole("button", { name: "Find report" }).click();
      await checkPdf("Download PDF");
      await go("/r/?t=revoked-sample&dl=1");
      await p.getByRole("heading", { name: "This link is no longer active" }).waitFor();
      assert.equal(await p.getByRole("button", { name: "Download report" }).count(), 0);
      assert.equal(await p.evaluate(() => window.fetches), 0);
    } finally {
      await b.close();
    }
  }
})().catch((e) => {
  console.error(e.message.slice(0, 320));
  process.exitCode = 1;
});
