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
import { formatAge, formatNumber, hidesReference } from "./logic";
import { titleYears, withTitle } from "./titles";
import type { LabPanel, LabParameter, LabResult, LabVisit, LabVisitTest } from "./types";
import { staffSupabase } from "@/lib/supabase/staffClient";
import { drawLetterheadFooter, drawLetterheadHeader, drawRoundedBox } from "@/lib/pdf/brand";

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
/** Without the reference column the other three use the full width. */
const NO_RANGE: typeof C = {
  name: C.name,
  result: { x: M + 244, w: 130 },
  unit: { x: M + 414, w: RIGHT - (M + 414) - 4 },
  range: { x: 0, w: 0 },
};

// Neutral, print-friendly palette. Colour is used only for the logo and for
// results outside the reference interval.
const INK = rgb(0.1, 0.1, 0.1);
const TEXT2 = rgb(0.27, 0.27, 0.27);
const MUTED = rgb(0.42, 0.42, 0.42);
const RULE_STRONG = rgb(0.17, 0.17, 0.17);
const RULE = rgb(0.72, 0.72, 0.72);
const RULE_LIGHT = rgb(0.86, 0.86, 0.86);
// Out-of-range results print in black and bold, with no red and no H or L beside them (the lab's choice).
const ABNORMAL = INK;
// Shown with two digits, as the lab writes them: 3 prints as 03.
const TWO_DIGITS = new Set(["EOS", "BASO", "MONO"]);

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
  /** From loadSignatures(), when many reports are built at once. Left out, they are fetched for this one. */
  signatures?: SignatureFiles;
};

type SignatureFiles = Record<keyof typeof SIGNATURE_PATHS, ArrayBuffer | null>;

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

/**
 * The doctors' signatures, for building released reports again. Unlike a single
 * report, this stops when a signature that exists can't be fetched, so a bad
 * connection can't replace signed reports with unsigned ones.
 */
export async function loadSignatures(): Promise<SignatureFiles> {
  const one = async (path: string) => {
    const bytes = await signatureBytes(path);
    if (bytes) return bytes;
    const at = path.lastIndexOf("/");
    const { data, error } = await staffSupabase.storage.from("reports").list(path.slice(0, at), { search: path.slice(at + 1) });
    if (error || data?.some((f) => f.name === path.slice(at + 1))) throw new Error("The doctors' signatures couldn't be loaded. Check your connection and try again.");
    return null;
  };
  const [microbiologist, pathologist] = await Promise.all([one(SIGNATURE_PATHS.microbiologist), one(SIGNATURE_PATHS.pathologist)]);
  return { microbiologist, pathologist };
}

/** A short reference interval for the range column ("< 200", ">= 40", "4.6 - 8.0") when the full text is long. */
function compactRange(low: number | null, high: number | null, decimals: number) {
  const fmt = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  const step = 10 ** -Math.max(0, decimals);
  if (low != null && high != null) return high >= 1000 && low > 0 ? `>= ${fmt(low)}` : `${fmt(low)} - ${fmt(high)}`;
  if (high != null) return `< ${fmt(high + step)}`;
  if (low != null) return `>= ${fmt(low)}`;
  return null;
}

export async function buildReportPdf(input: ReportInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Report ${input.visit.lab_no} - ${input.visit.patient_name}`);
  doc.setAuthor("Nova Diagnostics");
  doc.setCreator("Nova Lab");

  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const italic = await doc.embedFont(StandardFonts.HelveticaOblique);

  const [sigMicro, sigPath] = input.signatures
    ? [input.signatures.microbiologist, input.signatures.pathologist]
    : await Promise.all([signatureBytes(SIGNATURE_PATHS.microbiologist), signatureBytes(SIGNATURE_PATHS.pathologist)]);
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

  const withLetterhead = input.letterhead !== false;

  function header() {
    if (!withLetterhead) return;
    drawLetterheadHeader(page, { regular, italic });
  }

  const roundedBox = (x: number, top: number, w: number, h: number, r: number, color = RULE, thickness = 0.7) => drawRoundedBox(page, x, top, w, h, r, color, thickness);

  function patientBlock() {
    const top = HEADER_BOTTOM - 6;
    const sex = v.sex ? `${v.sex[0].toUpperCase()}${v.sex.slice(1)}` : "";
    const doctor = (v.doctor_name ?? "").split(",")[0].trim();
    const left: Array<[string, string]> = [
      // Older orders saved without Mr. / Mrs. get it from the sex and age.
      ["Patient Name", withTitle(v.patient_name, v.sex, titleYears(v.age_years, v.age_months, v.age_days))],
      ["Age / Sex", [ageText(v), sex].filter(Boolean).join(" / ") || "-"],
      ["Referred By", doctor || "Self"],
    ];
    // An order dated earlier than it was made also says when the report was really released.
    const dayIST = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    const right: Array<[string, string]> = [
      ["Sample ID", v.lab_no],
      ...(v.visit_date < dayIST(v.created_at)
        ? ([
            ["Sample Date", fmtDate(v.visit_date)],
            ["Reported On", fmtDate(dayIST(v.published_at ?? new Date().toISOString()))],
          ] as Array<[string, string]>)
        : ([["Date", fmtDate(v.visit_date)]] as Array<[string, string]>)),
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

  /** The columns of the test being printed. */
  let cols = C;
  const resultCentre = () => cols.result.x + cols.result.w / 2;

  function columnHeader() {
    hline(y + 13, 0.8, RULE_STRONG);
    text("TEST", C.name.x, y, 8, bold);
    textCenter("RESULT", y, 8, bold, INK, resultCentre());
    text("UNIT", cols.unit.x, y, 8, bold);
    if (cols === C) text("BIOLOGICAL REF. INTERVAL", C.range.x, y, 8, bold);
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

    // Each test starts on a new page: centred title, its own column headings, then the rows.
    current = null;
    if (testIndex > 0) newPage();
    else ensure(80);
    const noReference = (r: LabResult) => hidesReference(r.panel_id ? input.panels[r.panel_id]?.name : null, input.parameters[r.parameter_id]?.code ?? "");
    cols = rows.every(noReference) ? NO_RANGE : C;
    testTitle(test.test_name);
    current = test.test_name;
    // Long reference guidance (e.g. lipid risk bands) is printed once under the table, not in the column.
    const guide: Array<[string, string]> = [];

    for (const g of groups) {
      if (g.panel?.new_page && y < HEADER_BOTTOM - 220) newPage();
      // In a profile, single tests between groups get a little space so they don't read as part of the group above.
      if (!g.panel && groups.length > 1) y -= 8;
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
        let display =
          r.value_num != null && p.result_type !== "text" && p.result_type !== "option" && p.result_type !== "memo" ? formatNumber(Number(r.value_num), p.decimals) : (r.value_text ?? (r.value_num != null ? String(Number(r.value_num)) : "")); // a number saved before the parameter became a picklist or text
        if (TWO_DIGITS.has(p.code) && /^\d$/.test(display)) display = `0${display}`;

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

        const abnormal = Boolean(r.flag);
        const resultFont = abnormal ? bold : regular;
        const nameLines = wrap(regular, name, 9.5, C.name.w);
        const resultLines = wrap(resultFont, display, 9.5, cols.result.w);
        const unitLines = wrap(regular, r.unit ?? "", 9, cols.unit.w);
        const fullRange = noReference(r) ? "" : (r.ref_text ?? "");
        const short = fullRange.length > 26 ? compactRange(r.ref_low, r.ref_high, p.decimals) : null;
        if (short) guide.push([name, fullRange]);
        const rangeLines = wrap(regular, short ?? fullRange, 9, C.range.w);
        const lines = Math.max(nameLines.length, resultLines.length, unitLines.length, rangeLines.length, 1);
        ensure(lines * LH + 6);
        nameLines.forEach((ln, i) => text(ln, C.name.x, y - i * LH, 9.5));
        resultLines.forEach((ln, i) => {
          const lw = resultFont.widthOfTextAtSize(ln, 9.5);
          text(ln, resultCentre() - lw / 2, y - i * LH, 9.5, resultFont, abnormal ? ABNORMAL : INK);
        });
        unitLines.forEach((ln, i) => text(ln, cols.unit.x, y - i * LH, 9, regular, TEXT2));
        rangeLines.forEach((ln, i) => text(ln, C.range.x, y - i * LH, 9, regular, TEXT2));
        y -= (lines - 1) * LH + 16;

        if (!groupMethod && p.method?.trim()) {
          y += 3;
          note("Method:", p.method.trim(), 7.5, 0);
          y -= 3;
        }
        // Result comments are no longer printed; any saved earlier stay in the record only.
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
    if (guide.length) {
      y -= 4;
      ensure(24);
      text("REFERENCE GUIDE", C.name.x, y, 7.5, bold, TEXT2);
      y -= 12;
      for (const [label, body] of guide) note(`${label}:`, body, 7.5);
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
      drawLetterheadFooter(page, regular, M);
      if (pages.length > 1) textRight(`Page ${i + 1} of ${pages.length}`, RIGHT, 14, 7, regular, MUTED);
    } else if (pages.length > 1) {
      // Pre-printed paper has its own footer, so the page number sits between the signatures.
      textCenter(`Page ${i + 1} of ${pages.length}`, nameY - 12, 7.5, regular, MUTED);
    }
  });

  return doc.save();
}
