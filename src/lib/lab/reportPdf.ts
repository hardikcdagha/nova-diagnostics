/**
 * Builds the patient report PDF (A4) from the results.
 *
 * Everything is drawn as text and lines, so nothing overlaps: a header with
 * the Nova logo and contact details, a patient box, then each test as a
 * table (Investigation | Result | Unit | Biological reference interval) with
 * every column wrapping inside its own width. Each page ends with both
 * doctors' signature blocks and the lab's address. Signature images are kept
 * privately in storage (uploaded by an admin on Test catalogue → Report
 * signatures) and drawn above each name.
 */
import { PDFDocument, StandardFonts, degrees, rgb, type PDFEmbeddedPage, type PDFFont, type PDFPage } from "pdf-lib";
import { formatAge, formatNumber } from "./logic";
import type { LabPanel, LabParameter, LabResult, LabVisit, LabVisitTest } from "./types";
import { staffSupabase } from "@/lib/supabase/staffClient";

const W = 595.28;
const H = 841.89;
const M = 40; // page margin
const RIGHT = W - M;

// Results table columns: x and width of each.
const C = {
  name: { x: M + 8, w: 196 },
  result: { x: M + 212, w: 92 },
  unit: { x: M + 308, w: 66 },
  range: { x: M + 378, w: RIGHT - (M + 378) - 6 },
};

const INK = rgb(0.09, 0.11, 0.15);
const MUTED = rgb(0.4, 0.43, 0.48);
const LINE = rgb(0.84, 0.86, 0.89);
const ACCENT = rgb(0.05, 0.37, 0.4); // Nova teal
const TINT = rgb(0.94, 0.97, 0.97);
const BAND = rgb(0.96, 0.97, 0.98);
const HIGH = rgb(0.75, 0.13, 0.15);

const HEADER_BOTTOM = H - 100; // header ends here on every page
const FOOTER_TOP = 168; // signatures and address live below this

export const SIGNATURE_PATHS = {
  microbiologist: "_branding/signature-microbiologist.pdf",
  pathologist: "_branding/signature-pathologist.pdf",
} as const;

const DOCTORS = {
  microbiologist: { name: "Chandresh Dagha", lines: ["MSc Microbiology", "Microbiologist"] },
  pathologist: { name: "Dr. Sujeet N. Singh", lines: ["MBBS, DDR, AFIH, MBA", "Pathologist · Reg. No. 2003/05/2155"] },
};

const LAB = {
  address: "Shop No. 27, Daffodils CHS, Plot No 1-1 & 1-2, Sector-14, Vashi, Navi Mumbai - 400703",
  addressLines: ["Shop No. 27, Daffodils CHS, Plot No 1-1 & 1-2,", "Sector-14, Vashi, Navi Mumbai - 400703"],
  contact: "+91 84337 06778  ·  +91 88989 89096",
  web: "contact@novadiagnosticslab.com  ·  novadiagnosticslab.com",
};

/**
 * The NOVA wordmark as vector shapes (measured from public/images/nova-logo.jpg,
 * artwork units, y down), so the logo prints sharp at any size.
 */
const LOGO = {
  width: 705, // x 84 to 789
  height: 171, // y 81 to 252
  ox: 84,
  oy: 81,
  N: { color: rgb(0xd2 / 255, 0x46 / 255, 0x47 / 255), paths: ["M84 82 H121 V251 H84 Z", "M180 82 H217 V251 H180 Z", "M84 82 H123 L217 251 H178 Z"] },
  O: { color: rgb(0xe7 / 255, 0xa2 / 255, 0x3d / 255), cx: 335, cy: 166.5, r: 68.5, stroke: 36 },
  V: { color: rgb(0x62 / 255, 0x9d / 255, 0x5b / 255), paths: ["M441 82 H482 L525 207 L568 82 H609 L545 251 H505 Z"] },
  A: { color: rgb(0x49 / 255, 0x95 / 255, 0xa3 / 255), paths: ["M688 82 H721 L789 251 H753 L743 226 H666 L656 251 H620 Z"], counter: "M704.5 130 L728 188 H681 Z" },
};

export type ReportInput = {
  visit: LabVisit;
  tests: LabVisitTest[];
  results: LabResult[];
  parameters: Record<string, LabParameter>;
  panels: Record<string, LabPanel>;
  centreName?: string | null;
  verifiedAt?: string | null;
  draft?: boolean;
};

const REPLACE: Record<string, string> = { "≤": "<=", "≥": ">=", "₹": "Rs ", "′": "'", "″": '"', " ": " ", "→": "->", "×": "x", "–": "-", "—": "-", "‘": "'", "’": "'", "“": '"', "”": '"' };

function fmtDateTime(iso: string | null | undefined) {
  if (!iso) return "-";
  return new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true }).format(new Date(iso));
}

async function signatureBytes(path: string) {
  try {
    const { data } = await staffSupabase.storage.from("reports").download(path);
    return data ? await data.arrayBuffer() : null;
  } catch {
    return null;
  }
}

export async function buildReportPdf(input: ReportInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Report ${input.visit.lab_no}`);
  doc.setAuthor("Nova Diagnostics");
  doc.setCreator("Nova Lab");

  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const italic = await doc.embedFont(StandardFonts.HelveticaOblique);

  const [sigMicro, sigPath] = await Promise.all([
    signatureBytes(SIGNATURE_PATHS.microbiologist),
    signatureBytes(SIGNATURE_PATHS.pathologist),
  ]);
  // Each signature is stored as a one-page PDF; its page is placed on the report as is.
  const embedSignature = async (bytes: ArrayBuffer | null) => {
    if (!bytes) return null;
    try {
      return (await doc.embedPdf(bytes))[0] ?? null;
    } catch {
      return null;
    }
  };
  const signatures: Record<keyof typeof DOCTORS, PDFEmbeddedPage | null> = {
    microbiologist: await embedSignature(sigMicro),
    pathologist: await embedSignature(sigPath),
  };

  const safe = (font: PDFFont, s: string) =>
    [...(s ?? "")]
      .map((ch) => {
        if (REPLACE[ch]) return REPLACE[ch];
        try {
          font.encodeText(ch);
          return ch;
        } catch {
          return "?";
        }
      })
      .join("");

  /** Wraps text to a width, breaking long words too, so nothing runs past its column. */
  const wrap = (font: PDFFont, s: string, size: number, width: number) => {
    const out: string[] = [];
    for (const para of safe(font, s).split(/\r?\n/)) {
      let line = "";
      for (const raw of para.split(/\s+/)) {
        let word = raw;
        while (font.widthOfTextAtSize(word, size) > width && word.length > 1) {
          let cut = word.length - 1;
          while (cut > 1 && font.widthOfTextAtSize(word.slice(0, cut), size) > width) cut--;
          if (line) {
            out.push(line);
            line = "";
          }
          out.push(word.slice(0, cut));
          word = word.slice(cut);
        }
        const next = line ? `${line} ${word}` : word;
        if (font.widthOfTextAtSize(next, size) <= width) line = next;
        else {
          if (line) out.push(line);
          line = word;
        }
      }
      out.push(line);
    }
    return out.length ? out : [""];
  };

  /** One line that fits the width, ending in "..." when it had to be shortened. */
  const fit = (font: PDFFont, s: string, size: number, width: number) => {
    let t = safe(font, s);
    if (font.widthOfTextAtSize(t, size) <= width) return t;
    while (t.length > 1 && font.widthOfTextAtSize(`${t}...`, size) > width) t = t.slice(0, -1);
    return `${t.trimEnd()}...`;
  };

  const v = input.visit;
  const reported = input.verifiedAt ?? new Date().toISOString();
  const pages: PDFPage[] = [];
  let page!: PDFPage;
  let y = 0;

  const text = (s: string, x: number, yy: number, size = 9, font = regular, color = INK) => page.drawText(safe(font, s), { x, y: yy, size, font, color });
  const textRight = (s: string, xr: number, yy: number, size = 9, font = regular, color = INK) => {
    const t = safe(font, s);
    page.drawText(t, { x: xr - font.widthOfTextAtSize(t, size), y: yy, size, font, color });
  };
  const textCenter = (s: string, yy: number, size = 9, font = regular, color = INK) => {
    const t = safe(font, s);
    page.drawText(t, { x: (W - font.widthOfTextAtSize(t, size)) / 2, y: yy, size, font, color });
  };

  /** Letters spread evenly across a width (like the logo's "D I A G N O S T I C S"). */
  const spaced = (str: string, x: number, yy: number, width: number, size: number, font: PDFFont, color = INK) => {
    const chars = [...str];
    const total = chars.reduce((n, ch) => n + font.widthOfTextAtSize(ch, size), 0);
    const gap = chars.length > 1 ? (width - total) / (chars.length - 1) : 0;
    let cx = x;
    for (const ch of chars) {
      page.drawText(ch, { x: cx, y: yy, size, font, color });
      cx += font.widthOfTextAtSize(ch, size) + gap;
    }
  };

  function logo(x: number, top: number, width: number) {
    const k = width / LOGO.width;
    const at = { x: x - LOGO.ox * k, y: top + LOGO.oy * k, scale: k };
    for (const letter of [LOGO.N, LOGO.V, LOGO.A]) for (const d of letter.paths) page.drawSvgPath(d, { ...at, color: letter.color, borderWidth: 0 });
    page.drawSvgPath(LOGO.A.counter, { ...at, color: rgb(1, 1, 1), borderWidth: 0 });
    page.drawEllipse({ x: x + (LOGO.O.cx - LOGO.ox) * k, y: top - (LOGO.O.cy - LOGO.oy) * k, xScale: LOGO.O.r * k, yScale: LOGO.O.r * k, borderColor: LOGO.O.color, borderWidth: LOGO.O.stroke * k });
    const below = top - LOGO.height * k;
    spaced("DIAGNOSTICS", x + 1, below - 13, width - 2, 10.5, regular, rgb(0.33, 0.36, 0.4));
    const slogan = "Committed to Care!";
    const sw = italic.widthOfTextAtSize(slogan, 7.5);
    const sx = x + (width - sw) / 2;
    page.drawText(slogan, { x: sx, y: below - 25, size: 7.5, font: italic, color: MUTED });
    page.drawLine({ start: { x: x + 4, y: below - 22.5 }, end: { x: sx - 5, y: below - 22.5 }, thickness: 0.5, color: MUTED });
    page.drawLine({ start: { x: sx + sw + 5, y: below - 22.5 }, end: { x: x + width - 4, y: below - 22.5 }, thickness: 0.5, color: MUTED });
  }

  function header() {
    logo(M + 2, H - 26, 128);
    let yy = H - 34;
    text("NOVA DIAGNOSTICS", RIGHT - bold.widthOfTextAtSize("NOVA DIAGNOSTICS", 10.5), yy, 10.5, bold, ACCENT);
    yy -= 14;
    for (const ln of LAB.addressLines) {
      textRight(ln, RIGHT, yy, 8.5, regular, MUTED);
      yy -= 11.5;
    }
    textRight(LAB.contact, RIGHT, yy, 8.5, regular, MUTED);
    yy -= 11.5;
    textRight(LAB.web, RIGHT, yy, 8.5, regular, MUTED);
    page.drawLine({ start: { x: M, y: HEADER_BOTTOM + 8 }, end: { x: RIGHT, y: HEADER_BOTTOM + 8 }, thickness: 1.6, color: ACCENT });
  }

  function patientBox() {
    const top = HEADER_BOTTOM - 4;
    const sex = v.sex ? `${v.sex[0].toUpperCase()}${v.sex.slice(1)}` : "";
    const left: Array<[string, string]> = [
      ["Patient", v.patient_name],
      ["Age / Sex", `${formatAge(v.age_years, v.age_months, v.age_days)}${sex ? ` / ${sex}` : ""}`],
      ["Referred by", (v.doctor_name || "Self").split(",")[0]],
      ["Sample", input.centreName || (v.sample_source === "home" ? "Home collection" : "Lab")],
    ];
    const right: Array<[string, string]> = [
      ["Lab No.", v.lab_no],
      ["Registered", fmtDateTime(v.created_at)],
      ["Collected", fmtDateTime(v.collected_at ?? v.created_at)],
      ["Reported", fmtDateTime(reported)],
    ];
    const rowH = 16;
    const h = 12 + left.length * rowH;
    page.drawRectangle({ x: M, y: top - h, width: RIGHT - M, height: h, color: TINT, borderColor: LINE, borderWidth: 0.6 });
    const mid = M + (RIGHT - M) / 2 + 14;
    left.forEach(([label, value], i) => {
      const yy = top - 17 - i * rowH;
      text(label, M + 10, yy, 8, regular, MUTED);
      const vf = i === 0 ? bold : regular;
      const room = mid - (M + 76) - 12;
      let vs = i === 0 ? 12 : 10;
      while (vs > 8 && vf.widthOfTextAtSize(safe(vf, value), vs) > room) vs -= 0.5;
      text(fit(vf, value, vs, room), M + 76, yy, vs, vf);
    });
    right.forEach(([label, value], i) => {
      const yy = top - 17 - i * rowH;
      text(label, mid, yy, 8, regular, MUTED);
      text(fit(i === 0 ? bold : regular, value, 10, RIGHT - (mid + 62) - 8), mid + 62, yy, 10, i === 0 ? bold : regular);
    });
    y = top - h - 18;
  }

  function columnHeader() {
    page.drawRectangle({ x: M, y: y - 6, width: RIGHT - M, height: 19, color: ACCENT });
    const white = rgb(1, 1, 1);
    text("INVESTIGATION", C.name.x, y, 8, bold, white);
    text("RESULT", C.result.x, y, 8, bold, white);
    text("UNIT", C.unit.x, y, 8, bold, white);
    text("BIOLOGICAL REF. INTERVAL", C.range.x, y, 8, bold, white);
    y -= 22;
  }

  function newPage() {
    page = doc.addPage([W, H]);
    pages.push(page);
    header();
    patientBox();
    columnHeader();
  }

  const ensure = (space: number) => {
    if (y - space < FOOTER_TOP + 14) newPage();
  };

  newPage();

  const byTest = input.tests
    .filter((t) => t.status !== "cancelled")
    .map((t) => ({ test: t, rows: input.results.filter((r) => r.visit_test_id === t.id).sort((a, b) => a.position - b.position) }))
    .filter((g) => g.rows.some((r) => (r.value_text != null && r.value_text !== "") || r.value_num != null));

  for (const { test, rows } of byTest) {
    const groups: Array<{ panel: LabPanel | null; rows: LabResult[] }> = [];
    for (const r of rows) {
      const panel = r.panel_id ? (input.panels[r.panel_id] ?? null) : null;
      const last = groups[groups.length - 1];
      if (last && last.panel?.id === panel?.id) last.rows.push(r);
      else groups.push({ panel, rows: [r] });
    }

    // Test heading band.
    ensure(48);
    page.drawRectangle({ x: M, y: y - 6, width: RIGHT - M, height: 19, color: BAND });
    text(fit(bold, test.test_name.toUpperCase(), 10, RIGHT - M - 16), M + 8, y, 10, bold, ACCENT);
    y -= 22;

    for (const g of groups) {
      if (g.panel?.new_page && y < HEADER_BOTTOM - 160) newPage();
      if (g.panel && groups.length > 1) {
        ensure(30);
        text(g.panel.name, M + 8, y, 8.5, bold, INK);
        y -= 14;
      }
      const subByParam = new Map((g.panel?.lab_panel_parameters ?? []).map((pp) => [pp.parameter_id, pp.subheading]));

      for (const r of g.rows) {
        const p = input.parameters[r.parameter_id];
        if (!p) continue;
        const hasValue = (r.value_text != null && r.value_text !== "") || r.value_num != null;
        if (!hasValue) continue;
        const sub = subByParam.get(r.parameter_id);
        if (sub) {
          ensure(34);
          y -= 2;
          text(sub, C.name.x, y, 8, italic, MUTED);
          y -= 13;
        }

        const name = p.print_name || p.name;
        const display =
          r.value_num != null && p.result_type !== "text" && p.result_type !== "option" && p.result_type !== "memo" ? formatNumber(Number(r.value_num), p.decimals) : (r.value_text ?? "");

        if (p.result_type === "memo") {
          const lines = wrap(regular, display, 9, RIGHT - C.name.x - 8);
          ensure(16 + Math.min(lines.length, 4) * 12);
          text(name, C.name.x, y, 9, bold);
          y -= 13;
          for (const ln of lines) {
            ensure(12);
            text(ln, C.name.x, y, 9);
            y -= 12;
          }
          y -= 6;
          continue;
        }

        const flagged = Boolean(r.flag) && r.flag !== "A";
        const abnormalText = r.flag === "A";
        const nameLines = wrap(regular, name, 9.5, C.name.w);
        const resultFont = flagged || abnormalText ? bold : regular;
        const flagTag = r.flag === "HH" ? "H" : r.flag === "LL" ? "L" : r.flag === "A" ? "" : (r.flag ?? "");
        const resultLines = wrap(resultFont, display, 9.5, C.result.w - (flagTag ? 14 : 0));
        const unitLines = wrap(regular, r.unit ?? "", 9, C.unit.w);
        const rangeLines = wrap(regular, r.ref_text ?? "", 9, C.range.w);
        const lines = Math.max(nameLines.length, resultLines.length, unitLines.length, rangeLines.length, 1);
        const rowH = lines * 12 + 7;
        ensure(rowH);
        nameLines.forEach((ln, i) => text(ln, C.name.x, y - i * 12, 9.5));
        resultLines.forEach((ln, i) => text(ln, C.result.x, y - i * 12, 9.5, resultFont, flagged || abnormalText ? HIGH : INK));
        if (flagTag) {
          const w0 = resultFont.widthOfTextAtSize(resultLines[0], 9.5);
          text(flagTag, C.result.x + w0 + 4, y, 8.5, bold, HIGH);
        }
        unitLines.forEach((ln, i) => text(ln, C.unit.x, y - i * 12, 9, regular, MUTED));
        rangeLines.forEach((ln, i) => text(ln, C.range.x, y - i * 12, 9, regular, MUTED));
        // Hairline under the row's last line, clear of the text above and below it.
        const sepY = y - (lines - 1) * 12 - 5;
        page.drawLine({ start: { x: M + 4, y: sepY }, end: { x: RIGHT - 4, y: sepY }, thickness: 0.3, color: LINE });
        y -= rowH;
        if (r.comment) {
          for (const ln of wrap(italic, r.comment, 8, RIGHT - C.name.x - 18)) {
            ensure(11);
            text(ln, C.name.x + 10, y, 8, italic, MUTED);
            y -= 10;
          }
          y -= 2;
        }
        if (p.interpretation) {
          for (const ln of wrap(regular, p.interpretation, 7.5, RIGHT - C.name.x - 8)) {
            ensure(10);
            text(ln, C.name.x, y, 7.5, regular, MUTED);
            y -= 9.5;
          }
          y -= 3;
        }
      }

      if (g.panel?.interpretation) {
        y -= 2;
        for (const ln of wrap(regular, g.panel.interpretation, 7.5, RIGHT - M - 16)) {
          ensure(10);
          text(ln, M + 8, y, 7.5, regular, MUTED);
          y -= 9.5;
        }
      }
    }
    y -= 10;
  }

  ensure(34);
  text("H / L: above or below the reference interval.  Results in red are outside the interval.", M + 8, y, 7.5, regular, MUTED);
  y -= 16;
  textCenter("-- End of report --", y, 8.5, bold, MUTED);

  // Footer on every page: both signature blocks, the address and page numbers.
  pages.forEach((pg, i) => {
    page = pg;
    if (input.draft) {
      pg.drawText("DRAFT - NOT RELEASED", { x: 105, y: 400, size: 46, font: bold, color: rgb(0.85, 0.2, 0.2), opacity: 0.14, rotate: degrees(35) });
    }
    const lineY = 96;
    const blockW = 190;
    const blocks: Array<{ key: keyof typeof DOCTORS; x: number; align: "left" | "right" }> = [
      { key: "microbiologist", x: M + 6, align: "left" },
      { key: "pathologist", x: RIGHT - 6 - blockW, align: "right" },
    ];
    for (const b of blocks) {
      const sig = signatures[b.key];
      if (sig) {
        const maxW = 150;
        const maxH = 50;
        const scale = Math.min(maxW / sig.width, maxH / sig.height);
        const sw = sig.width * scale;
        const sh = sig.height * scale;
        const sx = b.align === "left" ? b.x : b.x + blockW - sw;
        pg.drawPage(sig, { x: sx, y: lineY + 3, width: sw, height: sh });
      }
      pg.drawLine({ start: { x: b.x, y: lineY }, end: { x: b.x + blockW, y: lineY }, thickness: 0.8, color: INK });
      const d = DOCTORS[b.key];
      const put = (s: string, yy: number, size: number, font: PDFFont, color = INK) => (b.align === "left" ? text(s, b.x, yy, size, font, color) : textRight(s, b.x + blockW, yy, size, font, color));
      put(d.name, lineY - 14, 10.5, bold);
      d.lines.forEach((ln, j) => put(ln, lineY - 26 - j * 10.5, 8, regular, MUTED));
    }
    pg.drawLine({ start: { x: M, y: 44 }, end: { x: RIGHT, y: 44 }, thickness: 0.8, color: ACCENT });
    textCenter(`Nova Diagnostics  ·  ${LAB.address}`, 32, 7, regular, MUTED);
    textCenter("Results relate only to the sample tested. Please correlate clinically.", 21, 6.5, italic, MUTED);
    const label = `Page ${i + 1} of ${pages.length}`;
    textRight(label, RIGHT, 32, 7, regular, MUTED);
    text(v.lab_no, M, 32, 7, regular, MUTED);
  });

  return doc.save();
}
