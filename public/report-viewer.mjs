// Only the temporary local file is read here. Keep just one rendered page in
// memory on phones, including when the original contains many scanned pages.
const el = (id) => document.getElementById(id);
const status = el("status");
async function preview() {
  const save = el("save");
  const file = new File([await (await fetch(save.href)).blob()], save.download, { type: "application/pdf" });
  const share = { files: [file] };
  if (navigator.canShare?.(share)) {
    el("share").hidden = false;
    el("share").onclick = async () => {
      try {
        await navigator.share(share);
      } catch (error) {
        if (error.name !== "AbortError") status.textContent = "Choose Save PDF to keep a copy.";
      }
    };
  }
  const assets = new URL("./report-engine/", import.meta.url);
  const pdf = await import(new URL("pdf.min.mjs", assets));
  pdf.GlobalWorkerOptions.workerSrc = new URL("pdf.worker.min.mjs", assets).href;
  const report = await pdf.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    isEvalSupported: false,
    standardFontDataUrl: new URL("standard_fonts/", assets).href,
    cMapUrl: new URL("cmaps/", assets).href,
    cMapPacked: true,
    wasmUrl: new URL("wasm/", assets).href,
  }).promise;
  const canvas = document.querySelector("canvas");
  const prev = el("prev"),
    next = el("next");
  async function render(number) {
    prev.disabled = next.disabled = true;
    canvas.hidden = true;
    const page = await report.getPage(number);
    const size = page.getViewport({ scale: 1 });
    const scale = Math.min(2000 / size.width, Math.sqrt(4000000 / (size.width * size.height)));
    const viewport = page.getViewport({ scale });
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    await page.render({ canvas, viewport }).promise;
    page.cleanup();
    canvas.hidden = false;
    canvas.setAttribute("aria-label", `Report page ${number} of ${report.numPages}`);
    el("count").textContent = `${number} / ${report.numPages}`;
    status.textContent = "If the download didn’t start, choose Save PDF.";
    el("pages").hidden = report.numPages === 1;
    prev.disabled = number === 1;
    next.disabled = number === report.numPages;
    prev.onclick = () => render(number - 1).catch(fallback);
    next.onclick = () => render(number + 1).catch(fallback);
    window.scrollTo(0, 0);
  }
  await render(1);
}
function fallback() {
  status.textContent = "Preview unavailable. Open the original PDF or choose Save PDF.";
  el("pages").hidden = true;
}
preview().catch(fallback);
