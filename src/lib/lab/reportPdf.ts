/**
 * Builds the patient report PDF from verified results, on the Nova letterhead.
 *
 * Layout follows the letterhead in /public/assets/letterhead.png (1055 x 1491):
 * opaque logo at the top, a clear body from about 11% to 80% of the height,
 * the signature line at about 84%, then printed doctor names and the footer.
 * Content is drawn in the clear body and the letterhead is painted on top, the
 * same way applyLetterhead() treats Crystal Reports PDFs.
 */
import { PDFDocument, StandardFonts, degrees, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { formatAge, formatNumber } from "./logic";
import type { LabPanel, LabParameter, LabResult, LabVisit, LabVisitTest } from "./types";

const W = 595;
const H = 842;
const LEFT = 42;
const RIGHT = W - 42;
const BODY_TOP = 748; // just under the tagline
const BODY_BOTTOM = 196; // keeps clear of the signature space above the line

const COL = { name: LEFT + 6, result: 262, unit: 352, range: 428 };
const INK = rgb(0.08, 0.1, 0.14);
const MUTED = rgb(0.38, 0.4, 0.45);
const LINE = rgb(0.8, 0.82, 0.85);
const ACCENT = rgb(0.05, 0.36, 0.39);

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

const REPLACE: Record<string, string> = { "≤": "<=", "≥": ">=", "₹": "Rs ", "′": "'", "″": '"', " ": " ", "→": "->", "×": "x" };

function fmtDateTime(iso: string | null | undefined) {
  if (!iso) return "";
  return new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
}

export async function buildReportPdf(input: ReportInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Report ${input.visit.lab_no}`);
  doc.setAuthor("Nova Diagnostics");
  doc.setCreator("Nova Lab");

  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const italic = await doc.embedFont(StandardFonts.HelveticaOblique);

  let letterhead: Awaited<ReturnType<typeof doc.embedPng>> | null = null;
  try {
    const res = await fetch("/assets/letterhead.png");
    if (res.ok) letterhead = await doc.embedPng(await res.arrayBuffer());
  } catch {
    letterhead = null;
  }

  const safe = (font: PDFFont, text: string) =>
    [...(text ?? "")]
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

  const wrap = (font: PDFFont, text: string, size: number, width: number) => {
    const out: string[] = [];
    for (const para of safe(font, text).split(/\r?\n/)) {
      let line = "";
      for (const word of para.split(/\s+/)) {
        const next = line ? `${line} ${word}` : word;
        if (font.widthOfTextAtSize(next, size) <= width) line = next;
        else {
          if (line) out.push(line);
          line = word;
        }
      }
      out.push(line);
    }
    return out;
  };

  const pages: PDFPage[] = [];
  let page!: PDFPage;
  let y = 0;

  const v = input.visit;
  const reported = input.verifiedAt ?? new Date().toISOString();

  const text = (s: string, x: number, yy: number, size = 9, font = regular, color = INK) =>
    page.drawText(safe(font, s), { x, y: yy, size, font, color });

  function patientBox() {
    const top = BODY_TOP;
    const h = 62;
    page.drawRectangle({ x: LEFT, y: top - h, width: RIGHT - LEFT, height: h, borderColor: LINE, borderWidth: 0.8 });
    const rows: Array<[string, string, string, string]> = [
      ["Patient", v.patient_name, "Lab No.", v.lab_no],
      ["Age / Sex", `${formatAge(v.age_years, v.age_months, v.age_days)} / ${v.sex[0].toUpperCase()}${v.sex.slice(1)}`, "Registered", fmtDateTime(v.created_at)],
      ["Referred by", v.doctor_name || "Self", "Collected", fmtDateTime(v.collected_at ?? v.created_at)],
      ["Sample", input.centreName || (v.sample_source === "home" ? "Home collection" : v.sample_source === "outside" ? "Outside sample" : "Lab"), "Reported", fmtDateTime(reported)],
    ];
    rows.forEach(([l1, v1, l2, v2], i) => {
      const yy = top - 14 - i * 13;
      text(l1, LEFT + 8, yy, 8, regular, MUTED);
      text(v1, LEFT + 70, yy, 9, i === 0 ? bold : regular);
      text(l2, 330, yy, 8, regular, MUTED);
      text(v2, 385, yy, 9, i === 0 ? bold : regular);
    });
    y = top - h - 16;
  }

  function columnHeader() {
    page.drawRectangle({ x: LEFT, y: y - 4, width: RIGHT - LEFT, height: 15, color: rgb(0.95, 0.96, 0.96) });
    text("TEST", COL.name, y, 7.5, bold, MUTED);
    text("RESULT", COL.result, y, 7.5, bold, MUTED);
    text("UNIT", COL.unit, y, 7.5, bold, MUTED);
    text("REFERENCE RANGE", COL.range, y, 7.5, bold, MUTED);
    y -= 18;
  }

  function newPage() {
    page = doc.addPage([W, H]);
    pages.push(page);
    page.drawRectangle({ x: 0, y: 0, width: W, height: H, color: rgb(1, 1, 1) });
    patientBox();
    columnHeader();
  }

  function ensure(space: number) {
    if (y - space < BODY_BOTTOM) newPage();
  }

  newPage();

  // Group: visit test -> panel (or single parameter), in order.
  const byTest = input.tests
    .filter((t) => t.status !== "cancelled")
    .map((t) => ({ test: t, rows: input.results.filter((r) => r.visit_test_id === t.id).sort((a, b) => a.position - b.position) }));

  for (const { test, rows } of byTest) {
    const groups: Array<{ panel: LabPanel | null; rows: LabResult[] }> = [];
    for (const r of rows) {
      const panel = r.panel_id ? (input.panels[r.panel_id] ?? null) : null;
      const last = groups[groups.length - 1];
      if (last && last.panel?.id === panel?.id) last.rows.push(r);
      else groups.push({ panel, rows: [r] });
    }

    for (const g of groups) {
      if (g.panel?.new_page && y < BODY_TOP - 120) newPage();
      ensure(40);
      const onlyParam = g.rows.length === 1 ? input.parameters[g.rows[0].parameter_id] : undefined;
      const sameAsParam = !g.panel && onlyParam && (onlyParam.print_name || onlyParam.name).toLowerCase() === test.test_name.toLowerCase();
      const heading = g.panel?.name ?? (groups.length === 1 && !sameAsParam ? test.test_name : "");
      if (heading) {
        text(heading.toUpperCase(), LEFT, y, 10, bold, ACCENT);
        y -= 15;
      }
      const subByParam = new Map((g.panel?.lab_panel_parameters ?? []).map((pp) => [pp.parameter_id, pp.subheading]));

      for (const r of g.rows) {
        const p = input.parameters[r.parameter_id];
        if (!p) continue;
        const hasValue = r.value_text != null && r.value_text !== "" ? true : r.value_num != null;
        if (!hasValue) continue;
        const sub = subByParam.get(r.parameter_id);
        if (sub) {
          ensure(30);
          text(sub, COL.name, y, 8.5, italic, MUTED);
          y -= 13;
        }

        const name = p.print_name || p.name;
        const display = r.value_num != null && p.result_type !== "text" && p.result_type !== "option" && p.result_type !== "memo"
          ? formatNumber(Number(r.value_num), p.decimals)
          : (r.value_text ?? "");

        if (p.result_type === "memo") {
          const lines = wrap(regular, display, 9, RIGHT - COL.name);
          ensure(14 + lines.length * 12);
          text(name, COL.name, y, 9, bold);
          y -= 13;
          for (const ln of lines) {
            ensure(12);
            text(ln, COL.name, y, 9);
            y -= 12;
          }
          y -= 4;
          continue;
        }

        const nameLines = wrap(regular, name, 9, COL.result - COL.name - 8);
        const rangeLines = wrap(regular, r.ref_text ?? "", 8.5, RIGHT - COL.range);
        const lines = Math.max(nameLines.length, rangeLines.length, 1);
        ensure(lines * 11 + 6);
        const flagged = Boolean(r.flag);
        nameLines.forEach((ln, i) => text(ln, COL.name, y - i * 11, 9));
        const shown = flagged ? `${display}  ${r.flag === "A" ? "*" : r.flag}` : display;
        text(shown, COL.result, y, 9, flagged ? bold : regular);
        if (r.unit) text(r.unit, COL.unit, y, 8.5, regular, MUTED);
        rangeLines.forEach((ln, i) => text(ln, COL.range, y - i * 11, 8.5, regular, MUTED));
        y -= lines * 11 + 3;
        if (r.comment) {
          for (const ln of wrap(italic, r.comment, 8, RIGHT - COL.name - 10)) {
            ensure(11);
            text(ln, COL.name + 10, y, 8, italic, MUTED);
            y -= 10;
          }
        }
        if (p.interpretation) {
          for (const ln of wrap(regular, p.interpretation, 7.5, RIGHT - COL.name)) {
            ensure(10);
            text(ln, COL.name, y, 7.5, regular, MUTED);
            y -= 9.5;
          }
          y -= 2;
        }
      }

      if (g.panel?.interpretation) {
        y -= 2;
        for (const ln of wrap(regular, g.panel.interpretation, 7.5, RIGHT - LEFT)) {
          ensure(10);
          text(ln, LEFT, y, 7.5, regular, MUTED);
          y -= 9.5;
        }
      }
      y -= 8;
      page.drawLine({ start: { x: LEFT, y: y + 4 }, end: { x: RIGHT, y: y + 4 }, thickness: 0.4, color: LINE });
      y -= 6;
    }
  }

  ensure(30);
  text("H / L: above or below the reference range.  HH / LL: critical.  *: abnormal.", LEFT, y, 7.5, regular, MUTED);
  y -= 12;
  text("-- End of report --", W / 2 - regular.widthOfTextAtSize("-- End of report --", 8) / 2, y, 8, regular, MUTED);

  pages.forEach((pg, i) => {
    page = pg;
    if (input.draft) {
      pg.drawText("DRAFT - NOT VERIFIED", { x: 120, y: 420, size: 44, font: bold, color: rgb(0.85, 0.2, 0.2), opacity: 0.18, rotate: degrees(35) });
    }
    const label = `Page ${i + 1} of ${pages.length}`;
    pg.drawText(label, { x: RIGHT - regular.widthOfTextAtSize(label, 7.5), y: BODY_BOTTOM - 12, size: 7.5, font: regular, color: MUTED });
    if (letterhead) pg.drawImage(letterhead, { x: 0, y: 0, width: W, height: H });
  });

  return doc.save();
}
