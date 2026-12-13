/**
 * A referring doctor's monthly statement as an A4 PDF, for the lab's
 * accounts and to hand to the doctor: Nova letterhead (or none, for
 * pre-printed paper), the doctor and the month, every referred order with
 * total charges (TC), concession (CON), paid (ADV), balance (BAL) and the
 * doctor's cut (PRO), then the month's summary, payments made to the doctor,
 * the balance due in words and signature lines.
 */
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { HEADER_BOTTOM_OFFSET, drawLetterheadFooter, drawLetterheadHeader, drawRoundedBox } from "@/lib/pdf/brand";
import { rupeesInWords } from "./billPdf";

export type StatementRow = { lab_no: string; date: string; patient: string; tests: string; tc: number; con: number; adv: number; bal: number; pro: number };
export type StatementPayment = { date: string; mode: string; reference?: string | null; amount: number };
export type StatementInput = {
  doctor: { name: string; qualification?: string | null; clinic?: string | null; mobile?: string | null };
  from: string; // YYYY-MM-DD, first day covered
  to: string; // YYYY-MM-DD, last day covered (a whole month prints as that month)
  rows: StatementRow[];
  carried: number; // owed from earlier months (negative = paid ahead)
  payments: StatementPayment[]; // made during the period
  basis: string; // how the cut was worked out, in words
  letterhead?: boolean;
};

const W = 595.28;
const H = 841.89;
const M = 36;
const RIGHT = W - M;
const CW = RIGHT - M;

const INK = rgb(0.1, 0.1, 0.1);
const TEXT2 = rgb(0.27, 0.27, 0.27);
const MUTED = rgb(0.42, 0.42, 0.42);
const RULE_STRONG = rgb(0.17, 0.17, 0.17);
const RULE_LIGHT = rgb(0.86, 0.86, 0.86);
const SHADE = rgb(0.955, 0.955, 0.955);

const FLOOR = 130; // rows stay above this; signatures and footer sit below
const REPLACE: Record<string, string> = { "₹": "Rs. ", "–": "-", "—": "-", "‘": "'", "’": "'", "“": '"', "”": '"', " ": " ", "·": "-" };

const whole = (n: number) => Math.round(n).toLocaleString("en-IN");
const money = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtDay = (d: string) => new Date(`${d.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "2-digit", timeZone: "UTC" });

export async function buildDoctorStatementPdf(input: StatementInput): Promise<Uint8Array> {
  const withLetterhead = input.letterhead !== false;
  const [yy, mm] = input.from.split("-").map(Number);
  const lastDay = new Date(Date.UTC(yy, mm, 0)).getUTCDate();
  const fullMonth = input.from.endsWith("-01") && input.to === `${input.from.slice(0, 7)}-${String(lastDay).padStart(2, "0")}`;
  const longDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  // monthText: "December 2026" for a whole month, else the dates.
  const monthText = fullMonth ? new Date(Date.UTC(yy, mm - 1, 1)).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }) : input.from === input.to ? longDay(input.from) : `${longDay(input.from)} to ${longDay(input.to)}`;
  const period = fullMonth ? `01 - ${String(lastDay).padStart(2, "0")} ${monthText}` : monthText;
  const short = fullMonth ? monthText.split(" ")[0] : "these dates";
  const inPeriod = fullMonth ? "this month" : "between these dates";

  const doc = await PDFDocument.create();
  doc.setTitle(`Doctor statement ${monthText} - ${input.doctor.name}`);
  doc.setAuthor("Nova Diagnostics");
  doc.setCreator("Nova Lab");
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const italic = await doc.embedFont(StandardFonts.HelveticaOblique);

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
  const wrap = (font: PDFFont, s: string, size: number, width: number) => {
    const out: string[] = [];
    let line = "";
    for (const word of safe(font, s).split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) <= width || !line) line = next;
      else {
        out.push(line);
        line = word;
      }
    }
    out.push(line);
    return out;
  };
  const fit = (font: PDFFont, s: string, size: number, width: number) => {
    let t = safe(font, s);
    if (font.widthOfTextAtSize(t, size) <= width) return t;
    while (t.length > 1 && font.widthOfTextAtSize(`${t}...`, size) > width) t = t.slice(0, -1);
    return `${t.trimEnd()}...`;
  };

  const pages: PDFPage[] = [];
  let page!: PDFPage;
  let y = 0;
  const text = (s: string, x: number, yy2: number, size = 9, font = regular, color = INK) => page.drawText(safe(font, s), { x, y: yy2, size, font, color });
  const textRight = (s: string, xr: number, yy2: number, size = 9, font = regular, color = INK) => {
    const t = safe(font, s);
    page.drawText(t, { x: xr - font.widthOfTextAtSize(t, size), y: yy2, size, font, color });
  };
  const textCenter = (s: string, yy2: number, size = 9, font = regular, color = INK) => {
    const t = safe(font, s);
    page.drawText(t, { x: (W - font.widthOfTextAtSize(t, size)) / 2, y: yy2, size, font, color });
  };
  const hline = (yy2: number, thickness: number, color = RULE_LIGHT, x1 = M, x2 = RIGHT) => page.drawLine({ start: { x: x1, y: yy2 }, end: { x: x2, y: yy2 }, thickness, color });

  // Columns: lab no, date, patient, tests, then five amounts (right-aligned edges).
  const X = { lab: M + 4, date: M + 64, patient: M + 112, tests: M + 194 };
  const AMT = [RIGHT - 194, RIGHT - 156, RIGHT - 114, RIGHT - 72, RIGHT - 4]; // TC CON ADV BAL PRO
  const TESTS_W = AMT[0] - 40 - X.tests;

  const totals = input.rows.reduce((t, r) => ({ tc: t.tc + r.tc, con: t.con + r.con, adv: t.adv + r.adv, bal: t.bal + r.bal, pro: t.pro + r.pro }), { tc: 0, con: 0, adv: 0, bal: 0, pro: 0 });
  const paid = input.payments.reduce((n, p) => n + p.amount, 0);
  const due = input.carried + totals.pro - paid;

  function tableHeader() {
    page.drawRectangle({ x: M, y: y - 7, width: CW, height: 21, color: SHADE });
    hline(y + 14, 0.8, RULE_STRONG);
    const h = (s: string, x: number) => text(s, x, y, 7.5, bold);
    h("LAB NO.", X.lab);
    h("DATE", X.date);
    h("PATIENT", X.patient);
    h("TESTS", X.tests);
    ["TC", "CON", "ADV", "BAL", "PRO"].forEach((s, i) => textRight(s, AMT[i], y, 7.5, bold));
    hline(y - 7, 0.5, RULE_STRONG);
    y -= 21;
  }

  function newPage(continued: boolean) {
    page = doc.addPage([W, H]);
    pages.push(page);
    if (withLetterhead) drawLetterheadHeader(page, { regular, italic });
    const top = H - HEADER_BOTTOM_OFFSET;
    textCenter(continued ? "DOCTOR STATEMENT (contd.)" : "DOCTOR STATEMENT", top - 12, 12, bold);

    const left: Array<[string, string]> = [
      ["Doctor", `${input.doctor.name}${input.doctor.qualification ? `, ${input.doctor.qualification}` : ""}`],
      ["Clinic", input.doctor.clinic || "-"],
      ["Mobile", input.doctor.mobile ? input.doctor.mobile.replace(/\D/g, "").slice(-10) : "-"],
    ];
    const right: Array<[string, string]> = [
      ...(fullMonth
        ? ([
            ["Month", monthText],
            ["Period", period],
          ] as Array<[string, string]>)
        : ([
            ["From", longDay(input.from)],
            ["To", longDay(input.to)],
          ] as Array<[string, string]>)),
      ["Orders", String(input.rows.length)],
    ];
    const boxTop = top - 26;
    const rowH = 16;
    const h = 14 + left.length * rowH;
    drawRoundedBox(page, M, boxTop, CW, h, 7);
    const divider = M + CW * 0.6;
    page.drawLine({ start: { x: divider, y: boxTop - 7 }, end: { x: divider, y: boxTop - h + 7 }, thickness: 0.4, color: RULE_LIGHT });
    const lv = M + 62;
    const rx = divider + 12;
    const rv = divider + 62;
    left.forEach(([label, value], i) => {
      const yy2 = boxTop - 18 - i * rowH;
      text(label, M + 10, yy2, 8, regular, MUTED);
      text(":", lv - 9, yy2, 8, regular, MUTED);
      text(fit(i === 0 ? bold : regular, value, i === 0 ? 10.5 : 9.5, divider - lv - 10), lv, yy2, i === 0 ? 10.5 : 9.5, i === 0 ? bold : regular);
    });
    right.forEach(([label, value], i) => {
      const yy2 = boxTop - 18 - i * rowH;
      text(label, rx, yy2, 8, regular, MUTED);
      text(":", rv - 9, yy2, 8, regular, MUTED);
      text(fit(i === 0 ? bold : regular, value, 9.5, RIGHT - rv - 8), rv, yy2, 9.5, i === 0 ? bold : regular);
    });
    y = boxTop - h - 22;
    tableHeader();
  }

  newPage(false);

  // Orders.
  if (!input.rows.length) {
    text(`No referred orders ${inPeriod}.`, X.lab, y, 9, italic, MUTED);
    y -= 18;
  }
  input.rows.forEach((r, i) => {
    const lines = wrap(regular, r.tests, 7.5, TESTS_W).slice(0, 4);
    const pLines = wrap(regular, r.patient, 8.5, X.tests - X.patient - 6).slice(0, 2);
    const rowH = Math.max(lines.length * 9.5, pLines.length * 10.5) + 9;
    if (y - rowH < FLOOR) newPage(true);
    text(fit(bold, r.lab_no, 8.5, X.date - X.lab - 4), X.lab, y, 8.5, bold);
    text(fmtDay(r.date), X.date, y, 8.5, regular, TEXT2);
    pLines.forEach((ln, j) => text(ln, X.patient, y - j * 10.5, 8.5));
    lines.forEach((ln, j) => text(ln, X.tests, y - j * 9.5, 7.5, regular, TEXT2));
    [r.tc, r.con, r.adv, r.bal, r.pro].forEach((v, k) => textRight(k === 1 && !v ? "0" : whole(v), AMT[k], y, 8.5, k === 4 ? bold : regular, k === 1 || k === 2 ? TEXT2 : INK));
    if (i < input.rows.length - 1) hline(y - rowH + 9 + 3.5, 0.4);
    y -= rowH;
  });

  // Totals row.
  if (y - 24 < FLOOR) newPage(true);
  hline(y + 9, 0.6, RULE_STRONG);
  y -= 6;
  text(`Total (${input.rows.length} order${input.rows.length === 1 ? "" : "s"})`, X.lab, y, 8.5, bold);
  [totals.tc, totals.con, totals.adv, totals.bal, totals.pro].forEach((v, k) => textRight(whole(v), AMT[k], y, 8.5, bold));
  y -= 8;
  hline(y, 0.6, RULE_STRONG);
  y -= 14;
  for (const ln of wrap(italic, `TC total charges, CON concession, ADV paid by patient, BAL balance with patient, PRO doctor's cut. ${input.basis}`, 7.5, CW - 8)) {
    text(ln, X.lab, y, 7.5, italic, MUTED);
    y -= 10;
  }
  y -= 10;

  // Summary on the right, payments on the left.
  const summaryRows: Array<[string, string, boolean?]> = [
    ["Total charges (TC)", money(totals.tc)],
    ["Concession (CON)", `- ${money(totals.con)}`],
    ["Net billed", money(totals.tc - totals.con)],
    [`Doctor's cut for ${short}`, money(totals.pro), true],
    [input.carried < 0 ? "Paid ahead earlier" : fullMonth ? "Due from earlier months" : "Due from before", input.carried < 0 ? `- ${money(-input.carried)}` : money(input.carried)],
    [fullMonth ? "Paid this month" : "Paid between these dates", `- ${money(paid)}`],
  ];
  const needed = summaryRows.length * 16 + 60 + Math.max(0, input.payments.length - 4) * 14;
  if (y - needed < FLOOR) newPage(true);
  const sx = RIGHT - 236;
  const sTop = y + 8;
  const sH = summaryRows.length * 16 + 42;
  drawRoundedBox(page, sx, sTop, 236, sH, 7);
  let sy = sTop - 18;
  for (const [label, value, strong] of summaryRows) {
    text(label, sx + 12, sy, 8.5, strong ? bold : regular, strong ? INK : TEXT2);
    textRight(value, RIGHT - 12, sy, 8.5, strong ? bold : regular);
    sy -= 16;
  }
  page.drawLine({ start: { x: sx + 12, y: sy + 9 }, end: { x: RIGHT - 12, y: sy + 9 }, thickness: 0.6, color: RULE_STRONG });
  sy -= 8;
  text(due < 0 ? "Paid ahead" : "Balance due to doctor", sx + 12, sy, 10.5, bold);
  textRight(`Rs. ${money(Math.abs(due))}`, RIGHT - 12, sy, 10.5, bold);

  // Payments made during the month.
  const px = M + 4;
  const pw = sx - 18 - px;
  let py = y;
  text(fullMonth ? `PAYMENTS TO DOCTOR IN ${monthText.toUpperCase()}` : `PAYMENTS TO DOCTOR, ${monthText.toUpperCase()}`, px, py, 7.5, bold, TEXT2);
  py -= 6;
  page.drawLine({ start: { x: px, y: py }, end: { x: px + pw, y: py }, thickness: 0.5, color: RULE_STRONG });
  py -= 13;
  if (!input.payments.length) {
    text(`No payment ${inPeriod}.`, px, py, 8.5, italic, MUTED);
    py -= 14;
  } else {
    for (const p of input.payments) {
      text(fmtDay(p.date), px, py, 8.5, regular, TEXT2);
      text(fit(regular, [p.mode, p.reference].filter(Boolean).join(" - "), 8.5, pw - 130), px + 58, py, 8.5);
      textRight(money(p.amount), px + pw, py, 8.5);
      py -= 14;
    }
  }
  py -= 8;
  text("Balance due in words", px, py, 7.5, bold, TEXT2);
  py -= 11;
  for (const ln of wrap(regular, due > 0 ? rupeesInWords(due) : "Nil", 8.5, pw)) {
    text(ln, px, py, 8.5);
    py -= 11;
  }
  y = Math.min(py, sTop - sH) - 10;

  // Every page: signatures, note and footer.
  pages.forEach((pg, i) => {
    page = pg;
    hline(88, 0.6, TEXT2, M + 8, M + 168);
    text("Received by (Doctor)", M + 8, 76, 8, regular, TEXT2);
    textRight("For Nova Diagnostics", RIGHT - 8, 110, 9, bold);
    hline(88, 0.6, TEXT2, RIGHT - 160, RIGHT - 8);
    textRight("Authorised Signatory", RIGHT - 8, 76, 8, regular, TEXT2);
    textCenter("Computer-generated statement. Amounts in rupees.", 62, 7, italic, MUTED);
    if (withLetterhead) drawLetterheadFooter(pg, regular, M);
    if (pages.length > 1) textCenter(`Page ${i + 1} of ${pages.length}`, withLetterhead ? 14 : 50, 7, regular, MUTED);
  });

  return doc.save();
}
