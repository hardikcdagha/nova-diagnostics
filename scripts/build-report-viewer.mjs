import { cpSync, mkdirSync } from "node:fs";

// Keep the viewer and worker on Nova's own origin. No PDF bytes leave the browser.
const src = "node_modules/pdfjs-dist";
const dest = "public/report-engine";
mkdirSync(dest, { recursive: true });
for (const file of ["pdf.min.mjs", "pdf.worker.min.mjs"]) {
  cpSync(`${src}/legacy/build/${file}`, `${dest}/${file}`);
}
for (const dir of ["standard_fonts", "cmaps", "wasm", "LICENSE"]) {
  cpSync(`${src}/${dir}`, `${dest}/${dir}`, { recursive: true });
}
