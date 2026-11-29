/**
 * Builds the patient report PDF (A4) from the results.
 *
 * A plain, business-style layout drawn entirely as vector text and lines, so
 * it prints sharp at any zoom: the Nova logo and contact details, a patient
 * block (name, age / sex, referred by, Sample ID, date), then each test as a
 * table (Test | Result | Unit | Bio. Ref. Interval) where every column wraps
 * inside its own width. Every page ends with both doctors' signatures and the
 * lab's address. Signature images are kept privately in storage (uploaded by
 * an admin on Test catalogue → Report signatures) and drawn above each name.
 *
 * The Sample ID is the order's lab number (date + that day's running count,
 * e.g. 261130-078), the same number printed on the tube labels.
 */
import { PDFDocument, StandardFonts, degrees, rgb, type PDFEmbeddedPage, type PDFFont, type PDFPage } from "pdf-lib";
import { formatAge, formatNumber } from "./logic";
import type { LabPanel, LabParameter, LabResult, LabVisit, LabVisitTest } from "./types";
import { staffSupabase } from "@/lib/supabase/staffClient";

const W = 595.28;
const H = 841.89;
const M = 36; // side margin
const RIGHT = W - M;
const CW = RIGHT - M; // content width

// Results table columns: x and width of each.
const C = {
  name: { x: M + 4, w: 212 },
  result: { x: M + 224, w: 84 },
  unit: { x: M + 314, w: 76 },
  range: { x: M + 396, w: RIGHT - (M + 396) - 4 },
};

// Neutral, print-friendly palette. Colour is used only for the logo and for
// results outside the reference interval.
const INK = rgb(0.1, 0.1, 0.1);
const TEXT2 = rgb(0.27, 0.27, 0.27);
const MUTED = rgb(0.42, 0.42, 0.42);
const RULE_STRONG = rgb(0.17, 0.17, 0.17);
const RULE = rgb(0.72, 0.72, 0.72);
const RULE_LIGHT = rgb(0.86, 0.86, 0.86);
const ABNORMAL = rgb(0.65, 0.1, 0.1);

const LH = 12.5; // line height of result rows
const HEADER_BOTTOM = H - 98; // the logo block ends here on every page
const CONTENT_FLOOR = 170; // results stay above this; signatures and footer sit below

export const SIGNATURE_PATHS = {
  microbiologist: "_branding/signature-microbiologist.pdf",
  pathologist: "_branding/signature-pathologist.pdf",
} as const;

const DOCTORS = {
  microbiologist: { name: "Chandresh Dagha", lines: ["MSc Microbiology", "Microbiologist"] },
  pathologist: { name: "Dr. Sujeet N. Singh", lines: ["MBBS, DDR, AFIH, MBA", "Pathologist, Reg. No. 2003/05/2155"] },
};

const LAB = {
  address: "Shop No. 27, Daffodils CHS, Plot No 1-1 & 1-2, Sector-14, Vashi, Navi Mumbai - 400703, Maharashtra, India",
  contactLine: "Tel: +91 8433706778  /  Call: +91 8898989096   \u2022   Email: contact@novadiagnosticslab.com",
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
  /**
   * false leaves out the logo header and the address footer (for printing on
   * the clinic's pre-printed letterhead paper). Everything else stays in the
   * same place, so it lines up with the paper's header and footer.
   */
  letterhead?: boolean;
};

const REPLACE: Record<string, string> = { "≤": "<=", "≥": ">=", "₹": "Rs ", "′": "'", "″": '"', " ": " ", "→": "->", "×": "x", "–": "-", "—": "-", "‘": "'", "’": "'", "“": '"', "”": '"' };

function fmtDate(isoDate: string | null | undefined) {
  if (!isoDate) return "-";
  const d = /^\d{4}-\d{2}-\d{2}$/.test(isoDate) ? new Date(`${isoDate}T12:00:00+05:30`) : new Date(isoDate);
  return new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric" }).format(d);
}

function ageText(v: LabVisit) {
  if (v.age_years != null && !v.age_months && !v.age_days) return `${v.age_years} ${v.age_years === 1 ? "Year" : "Years"}`;
  return formatAge(v.age_years, v.age_months, v.age_days);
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
  doc.setTitle(`Report ${input.visit.lab_no} - ${input.visit.patient_name}`);
  doc.setAuthor("Nova Diagnostics");
  doc.setCreator("Nova Lab");

  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const italic = await doc.embedFont(StandardFonts.HelveticaOblique);

  const [sigMicro, sigPath] = await Promise.all([signatureBytes(SIGNATURE_PATHS.microbiologist), signatureBytes(SIGNATURE_PATHS.pathologist)]);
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
  const pages: PDFPage[] = [];
  let page!: PDFPage;
  let y = 0;

  const text = (s: string, x: number, yy: number, size = 9, font = regular, color = INK) => page.drawText(safe(font, s), { x, y: yy, size, font, color });
  const textRight = (s: string, xr: number, yy: number, size = 9, font = regular, color = INK) => {
    const t = safe(font, s);
    page.drawText(t, { x: xr - font.widthOfTextAtSize(t, size), y: yy, size, font, color });
  };
  const textCenter = (s: string, yy: number, size = 9, font = regular, color = INK, cx = W / 2) => {
    const t = safe(font, s);
    page.drawText(t, { x: cx - font.widthOfTextAtSize(t, size) / 2, y: yy, size, font, color });
  };
  const hline = (yy: number, thickness: number, color = RULE, x1 = M, x2 = RIGHT) => page.drawLine({ start: { x: x1, y: yy }, end: { x: x2, y: yy }, thickness, color });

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
    spaced("DIAGNOSTICS", x + 0.5, below - 12, width - 1, 9.5, regular, TEXT2);
    const slogan = "Committed to Care!";
    const sw = italic.widthOfTextAtSize(slogan, 7);
    const sx = x + (width - sw) / 2;
    page.drawText(slogan, { x: sx, y: below - 22.5, size: 7, font: italic, color: MUTED });
    const ly = below - 20.2;
    page.drawLine({ start: { x: x + 2, y: ly }, end: { x: sx - 5, y: ly }, thickness: 0.45, color: MUTED });
    page.drawLine({ start: { x: sx + sw + 5, y: ly }, end: { x: x + width - 2, y: ly }, thickness: 0.45, color: MUTED });
  }

  const withLetterhead = input.letterhead !== false;

  function header() {
    if (!withLetterhead) return;
    const lw = 150;
    logo((W - lw) / 2, H - 26, lw);
  }

  /** Rectangle with rounded corners, outline only. */
  const roundedBox = (x: number, top: number, w: number, h: number, r: number, color = RULE, thickness = 0.7) =>
    page.drawSvgPath(`M${r} 0 H${w - r} A${r} ${r} 0 0 1 ${w} ${r} V${h - r} A${r} ${r} 0 0 1 ${w - r} ${h} H${r} A${r} ${r} 0 0 1 0 ${h - r} V${r} A${r} ${r} 0 0 1 ${r} 0 Z`, {
      x,
      y: top,
      borderColor: color,
      borderWidth: thickness,
    });

  function patientBlock() {
    const top = HEADER_BOTTOM - 6;
    const sex = v.sex ? `${v.sex[0].toUpperCase()}${v.sex.slice(1)}` : "";
    const doctor = (v.doctor_name ?? "").split(",")[0].trim();
    const left: Array<[string, string]> = [
      ["Patient Name", v.patient_name],
      ["Age / Sex", `${ageText(v)}${sex ? ` / ${sex}` : ""}`],
      ["Referred By", doctor || "Self"],
    ];
    const right: Array<[string, string]> = [
      ["Sample ID", v.lab_no],
      ["Date", fmtDate(v.visit_date)],
    ];
    const rowH = 16;
    const h = 14 + left.length * rowH;
    roundedBox(M, top, CW, h, 7, rgb(0.55, 0.55, 0.55), 0.7);
    const divider = M + CW * 0.64;
    page.drawLine({ start: { x: divider, y: top - 7 }, end: { x: divider, y: top - h + 7 }, thickness: 0.4, color: RULE_LIGHT });

    const lx = M + 10;
    const lv = M + 88;
    const rx = divider + 12;
    const rv = divider + 82;
    left.forEach(([label, value], i) => {
      const yy = top - 18 - i * rowH;
      text(label, lx, yy, 8, regular, MUTED);
      text(":", lv - 9, yy, 8, regular, MUTED);
      const vf = i === 0 ? bold : regular;
      const room = divider - lv - 10;
      let vs = i === 0 ? 10.5 : 9.5;
      while (vs > 8 && vf.widthOfTextAtSize(safe(vf, value), vs) > room) vs -= 0.5;
      text(fit(vf, value, vs, room), lv, yy, vs, vf);
    });
    right.forEach(([label, value], i) => {
      const yy = top - 18 - i * rowH;
      text(label, rx, yy, 8, regular, MUTED);
      text(":", rv - 9, yy, 8, regular, MUTED);
      const vf = i === 0 ? bold : regular;
      text(fit(vf, value, 9.5, RIGHT - rv - 8), rv, yy, 9.5, vf);
    });
    y = top - h - 26;
  }

  const resultCentre = C.result.x + C.result.w / 2;

  function columnHeader() {
    hline(y + 13, 0.8, RULE_STRONG);
    text("TEST", C.name.x, y, 8, bold);
    textCenter("RESULT", y, 8, bold, INK, resultCentre);
    text("UNIT", C.unit.x, y, 8, bold);
    text("BIOLOGICAL REF. INTERVAL", C.range.x, y, 8, bold);
    hline(y - 6, 0.5, RULE_STRONG);
    y -= 25;
  }

  /** The test being printed, so a page break repeats its title and column headings. */
  let current: string | null = null;

  function testTitle(title: string) {
    textCenter(fit(bold, title, 11, CW - 20), y, 11, bold);
    y -= 22;
    columnHeader();
  }

  function newPage() {
    page = doc.addPage([W, H]);
    pages.push(page);
    header();
    patientBlock();
    if (current) testTitle(`${current} (contd.)`);
  }

  const ensure = (space: number) => {
    if (y - space < CONTENT_FLOOR) newPage();
  };

  /** A labelled paragraph (Method, Note, Interpretation) across the table width. */
  const note = (label: string, body: string, size = 7.5, indent = 0) => {
    const x = C.name.x + indent;
    const width = RIGHT - 4 - x;
    const lw = bold.widthOfTextAtSize(`${label} `, size);
    const lines = wrap(regular, body, size, width - lw);
    lines.forEach((ln, i) => {
      ensure(size + 4);
      if (i === 0) text(label, x, y, size, bold, TEXT2);
      text(ln, x + lw, y, size, regular, TEXT2);
      y -= size + 3.5;
    });
  };

  newPage();
  y += 4;

  const byTest = input.tests
    .filter((t) => t.status !== "cancelled")
    .map((t) => ({ test: t, rows: input.results.filter((r) => r.visit_test_id === t.id).sort((a, b) => a.position - b.position) }))
    .filter((g) => g.rows.some((r) => (r.value_text != null && r.value_text !== "") || r.value_num != null));

  byTest.forEach(({ test, rows }, testIndex) => {
    const groups: Array<{ panel: LabPanel | null; rows: LabResult[] }> = [];
    for (const r of rows) {
      const panel = r.panel_id ? (input.panels[r.panel_id] ?? null) : null;
      const last = groups[groups.length - 1];
      if (last && last.panel?.id === panel?.id) last.rows.push(r);
      else groups.push({ panel, rows: [r] });
    }

    // Each test: centred title, its own column headings, then the rows.
    current = null;
    ensure(testIndex > 0 ? 92 : 80);
    if (testIndex > 0) y -= 12;
    testTitle(test.test_name);
    current = test.test_name;

    for (const g of groups) {
      if (g.panel?.new_page && y < HEADER_BOTTOM - 220) newPage();
      if (g.panel && groups.length > 1) {
        ensure(34);
        text(g.panel.name, C.name.x, y, 9.5, bold);
        hline(y - 2.4, 0.5, INK, C.name.x, C.name.x + bold.widthOfTextAtSize(safe(bold, g.panel.name), 9.5));
        y -= 17;
      }
      const subByParam = new Map((g.panel?.lab_panel_parameters ?? []).map((pp) => [pp.parameter_id, pp.subheading]));
      const shown = g.rows.filter((r) => input.parameters[r.parameter_id] && ((r.value_text != null && r.value_text !== "") || r.value_num != null));
      // One method shared by the whole group prints once, under it; otherwise under each row.
      const methods = [...new Set(shown.map((r) => input.parameters[r.parameter_id].method?.trim()).filter(Boolean) as string[])];
      const groupMethod = methods.length === 1 && shown.every((r) => input.parameters[r.parameter_id].method?.trim() === methods[0]) && shown.length > 1 ? methods[0] : null;

      for (const r of shown) {
        const p = input.parameters[r.parameter_id];
        const sub = subByParam.get(r.parameter_id);
        if (sub) {
          ensure(36);
          y -= 3;
          text(sub, C.name.x, y, 9, bold);
          hline(y - 2.2, 0.5, INK, C.name.x, C.name.x + bold.widthOfTextAtSize(safe(bold, sub), 9));
          y -= 16;
        }

        const name = p.print_name || p.name;
        const display =
          r.value_num != null && p.result_type !== "text" && p.result_type !== "option" && p.result_type !== "memo" ? formatNumber(Number(r.value_num), p.decimals) : (r.value_text ?? "");

        if (p.result_type === "memo") {
          const lines = wrap(regular, display, 9, RIGHT - 4 - C.name.x);
          ensure(18 + Math.min(lines.length, 3) * LH);
          text(name, C.name.x, y, 9.5, bold);
          y -= 14;
          for (const ln of lines) {
            ensure(LH);
            text(ln, C.name.x, y, 9);
            y -= LH;
          }
          y -= 6;
          continue;
        }

        const flagged = Boolean(r.flag) && r.flag !== "A";
        const abnormal = flagged || r.flag === "A";
        const flagTag = r.flag === "HH" ? "H" : r.flag === "LL" ? "L" : r.flag === "A" ? "" : (r.flag ?? "");
        const resultFont = abnormal ? bold : regular;
        const nameLines = wrap(regular, name, 9.5, C.name.w);
        const resultLines = wrap(resultFont, display, 9.5, C.result.w - (flagTag ? 14 : 0));
        const unitLines = wrap(regular, r.unit ?? "", 9, C.unit.w);
        const rangeLines = wrap(regular, r.ref_text ?? "", 9, C.range.w);
        const lines = Math.max(nameLines.length, resultLines.length, unitLines.length, rangeLines.length, 1);
        ensure(lines * LH + 6);
        nameLines.forEach((ln, i) => text(ln, C.name.x, y - i * LH, 9.5));
        resultLines.forEach((ln, i) => {
          const lw = resultFont.widthOfTextAtSize(ln, 9.5);
          const tagW = i === 0 && flagTag ? bold.widthOfTextAtSize(flagTag, 8.5) + 5 : 0;
          const x0 = resultCentre - (lw + tagW) / 2;
          text(ln, x0, y - i * LH, 9.5, resultFont, abnormal ? ABNORMAL : INK);
          if (tagW) text(flagTag, x0 + lw + 5, y, 8.5, bold, ABNORMAL);
        });
        unitLines.forEach((ln, i) => text(ln, C.unit.x, y - i * LH, 9, regular, TEXT2));
        rangeLines.forEach((ln, i) => text(ln, C.range.x, y - i * LH, 9, regular, TEXT2));
        y -= (lines - 1) * LH + 16;

        if (!groupMethod && p.method?.trim()) {
          y += 3;
          note("Method:", p.method.trim(), 7.5, 0);
          y -= 3;
        }
        if (r.comment) {
          y += 2;
          note("Note:", r.comment, 8, 0);
          y -= 3;
        }
        if (p.interpretation) {
          y += 2;
          note("Interpretation:", p.interpretation, 7.5, 0);
          y -= 4;
        }
      }

      if (groupMethod) {
        y -= 1;
        note("Method:", groupMethod);
        y -= 3;
      }
      if (g.panel?.interpretation) {
        y -= 2;
        note("Interpretation:", g.panel.interpretation);
        y -= 3;
      }
    }
    y -= 6;
  });
  current = null;

  ensure(30);
  y -= 4;
  textCenter("*** End of Report ***", y, 8, bold, MUTED);

  // Every page: signatures, address footer and page number.
  pages.forEach((pg, i) => {
    page = pg;
    if (input.draft) {
      pg.drawText("DRAFT - NOT RELEASED", { x: 105, y: 400, size: 46, font: bold, color: rgb(0.8, 0.15, 0.15), opacity: 0.12, rotate: degrees(35) });
    }
    const nameY = 98;
    const blocks: Array<{ key: keyof typeof DOCTORS; align: "left" | "right" }> = [
      { key: "microbiologist", align: "left" },
      { key: "pathologist", align: "right" },
    ];
    for (const b of blocks) {
      const d = DOCTORS[b.key];
      const blockW = Math.max(bold.widthOfTextAtSize(d.name, 10), ...d.lines.map((ln) => regular.widthOfTextAtSize(ln, 8)));
      const x0 = b.align === "left" ? M + 4 : RIGHT - 4 - blockW;
      const sig = signatures[b.key];
      if (sig) {
        const scale = Math.min(140 / sig.width, 46 / sig.height);
        const sw = sig.width * scale;
        const sh = sig.height * scale;
        const sx = b.align === "left" ? x0 : RIGHT - 4 - sw;
        pg.drawPage(sig, { x: sx, y: nameY + 13, width: sw, height: sh });
      }
      const put = (s: string, yy: number, size: number, font: PDFFont, color = INK) => (b.align === "left" ? text(s, x0, yy, size, font, color) : textRight(s, RIGHT - 4, yy, size, font, color));
      put(d.name, nameY, 10, bold);
      d.lines.forEach((ln, j) => put(ln, nameY - 12 - j * 10.5, 8, regular, TEXT2));
    }

    if (withLetterhead) {
      // Footer as on the lab's letterhead: address, then phone and email.
      hline(56, 0.6, RULE_STRONG);
      textCenter(LAB.address, 41, 8, regular, TEXT2);
      textCenter(LAB.contactLine, 29, 8, regular, TEXT2);
      if (pages.length > 1) textRight(`Page ${i + 1} of ${pages.length}`, RIGHT, 14, 7, regular, MUTED);
    } else if (pages.length > 1) {
      // Pre-printed paper has its own footer, so the page number sits between the signatures.
      textCenter(`Page ${i + 1} of ${pages.length}`, nameY - 12, 7.5, regular, MUTED);
    }
  });

  return doc.save();
}
