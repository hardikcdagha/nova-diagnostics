/**
 * The patient's bill / receipt as an A4 PDF, in the same style as the
 * reports: Nova letterhead (or none, for the clinic's pre-printed paper),
 * patient and bill details, the tests with their prices, discount, total,
 * amount in words, payments received and the balance.
 */
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { formatAge } from "./logic";
import { titleYears, withTitle } from "./titles";
import { PAYMENT_MODES } from "./types";
import type { VisitBundle } from "./api";
import { HEADER_BOTTOM_OFFSET, drawLetterheadFooter, drawLetterheadHeader, drawRoundedBox } from "@/lib/pdf/brand";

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

const FLOOR = 150; // rows stay above this; signature and footer sit below

const REPLACE: Record<string, string> = { "₹": "Rs. ", "–": "-", "—": "-", "‘": "'", "’": "'", "“": '"', "”": '"', " ": " " };

const money = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

function below100(n: number) {
  return n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ""}`;
}
function below1000(n: number) {
  const h = Math.floor(n / 100);
  const r = n % 100;
  return [h ? `${ONES[h]} Hundred` : "", r ? below100(r) : ""].filter(Boolean).join(" ");
}
/** Indian numbering: crore, lakh, thousand. */
function inWords(n: number) {
  if (n === 0) return "Zero";
  const parts: string[] = [];
  const crore = Math.floor(n / 1e7);
  const lakh = Math.floor((n % 1e7) / 1e5);
  const thousand = Math.floor((n % 1e5) / 1e3);
  const rest = n % 1e3;
  if (crore) parts.push(`${inWords(crore)} Crore`);
  if (lakh) parts.push(`${below100(lakh)} Lakh`);
  if (thousand) parts.push(`${below100(thousand)} Thousand`);
  if (rest) parts.push(below1000(rest));
  return parts.join(" ");
}
export function rupeesInWords(amount: number) {
  const rupees = Math.floor(Math.abs(amount) + 1e-6);
  const paise = Math.round((Math.abs(amount) - rupees) * 100);
  return `Rupees ${inWords(rupees)}${paise ? ` and ${below100(paise)} Paise` : ""} Only`;
}

function fmtDate(iso: string, withTime = false) {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    ...(withTime ? { hour: "numeric", minute: "2-digit", hour12: true } : {}),
  }).format(new Date(iso));
}

export async function buildBillPdf(bundle: VisitBundle, opts: { letterhead?: boolean } = {}): Promise<Uint8Array> {
  if (!bundle.invoice) throw new Error("This order has no bill.");
  const inv = bundle.invoice;
  const v = bundle.visit;
  const withLetterhead = opts.letterhead !== false;

  const doc = await PDFDocument.create();
  doc.setTitle(`Bill ${inv.bill_no} - ${v.patient_name}`);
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
  const text = (s: string, x: number, yy: number, size = 9, font = regular, color = INK) => page.drawText(safe(font, s), { x, y: yy, size, font, color });
  const textRight = (s: string, xr: number, yy: number, size = 9, font = regular, color = INK) => {
    const t = safe(font, s);
    page.drawText(t, { x: xr - font.widthOfTextAtSize(t, size), y: yy, size, font, color });
  };
  const textCenter = (s: string, yy: number, size = 9, font = regular, color = INK) => {
    const t = safe(font, s);
    page.drawText(t, { x: (W - font.widthOfTextAtSize(t, size)) / 2, y: yy, size, font, color });
  };
  const hline = (yy: number, thickness: number, color = RULE_LIGHT, x1 = M, x2 = RIGHT) => page.drawLine({ start: { x: x1, y: yy }, end: { x: x2, y: yy }, thickness, color });

  const tests = bundle.tests.filter((t) => t.status !== "cancelled");
  const paid = bundle.payments.reduce((n, p) => n + Number(p.amount_inr), 0);
  const total = Number(inv.total_inr);
  const discount = Number(inv.discount_inr);
  const balance = Math.max(0, Math.round((total - paid) * 100) / 100);
  // Paid more than the bill, and the extra not given back yet.
  const refundDue = Math.max(0, Math.round((paid - total) * 100) / 100);
  const sex = v.sex ? `${v.sex[0].toUpperCase()}${v.sex.slice(1)}` : "";
  const age = v.age_years != null && !v.age_months && !v.age_days ? `${v.age_years} ${v.age_years === 1 ? "Year" : "Years"}` : formatAge(v.age_years, v.age_months, v.age_days);

  // Column positions for the tests table.
  const COL_NO = M + 8;
  const COL_TEST = M + 46;
  const COL_AMT = RIGHT - 8;

  function tableHeader() {
    hline(y + 13, 0.8, RULE_STRONG);
    text("S.NO.", COL_NO, y, 8, bold);
    text("TEST / SERVICE", COL_TEST, y, 8, bold);
    textRight("AMOUNT (RS.)", COL_AMT, y, 8, bold);
    hline(y - 6, 0.5, RULE_STRONG);
    y -= 24;
  }

  function newPage(continued: boolean) {
    page = doc.addPage([W, H]);
    pages.push(page);
    if (withLetterhead) drawLetterheadHeader(page, { regular, italic });
    const top = H - HEADER_BOTTOM_OFFSET;
    textCenter(continued ? "BILL / RECEIPT (contd.)" : "BILL / RECEIPT", top - 12, 12, bold);

    // Patient and bill details.
    const boxTop = top - 26;
    const left: Array<[string, string]> = [
      // Older orders saved without Mr. / Mrs. get it from the sex and age.
      ["Patient Name", withTitle(v.patient_name, v.sex, titleYears(v.age_years, v.age_months, v.age_days))],
      ["Age / Sex", [age, sex].filter(Boolean).join(" / ") || "-"],
      ["Mobile", v.mobile ? v.mobile.replace(/\D/g, "").slice(-10) : "-"],
      ["Referred By", (v.doctor_name ?? "").split(",")[0].trim() || "Self"],
    ];
    const right: Array<[string, string]> = [
      ["Bill No.", inv.bill_no],
      ["Sample ID", v.lab_no],
      ["Bill Date", fmtDate(inv.created_at)],
      ["Payment", balance > 0 ? `Balance due Rs. ${money(balance)}` : refundDue > 0 ? `Refund due Rs. ${money(refundDue)}` : "Paid in full"],
    ];
    const rowH = 16;
    const h = 14 + left.length * rowH;
    drawRoundedBox(page, M, boxTop, CW, h, 7);
    const divider = M + CW * 0.6;
    page.drawLine({ start: { x: divider, y: boxTop - 7 }, end: { x: divider, y: boxTop - h + 7 }, thickness: 0.4, color: RULE_LIGHT });
    const lv = M + 88;
    const rx = divider + 12;
    const rv = divider + 76;
    left.forEach(([label, value], i) => {
      const yy = boxTop - 18 - i * rowH;
      text(label, M + 10, yy, 8, regular, MUTED);
      text(":", lv - 9, yy, 8, regular, MUTED);
      text(fit(i === 0 ? bold : regular, value, i === 0 ? 10.5 : 9.5, divider - lv - 10), lv, yy, i === 0 ? 10.5 : 9.5, i === 0 ? bold : regular);
    });
    right.forEach(([label, value], i) => {
      const yy = boxTop - 18 - i * rowH;
      text(label, rx, yy, 8, regular, MUTED);
      text(":", rv - 9, yy, 8, regular, MUTED);
      text(fit(i === 0 || i === 3 ? bold : regular, value, 9.5, RIGHT - rv - 8), rv, yy, 9.5, i === 0 || i === 3 ? bold : regular);
    });
    y = boxTop - h - 14;
    if (inv.bill_to === "account" && inv.account_name) {
      text(`Billed to: ${inv.account_name}`, M + 4, y, 8.5, regular, TEXT2);
      y -= 14;
    }
    y -= 14;
    tableHeader();
  }

  newPage(false);

  // Tests and prices.
  tests.forEach((t, i) => {
    const lines = wrap(regular, t.test_name, 9.5, COL_AMT - 90 - COL_TEST);
    const rowH = (lines.length - 1) * 12 + 18;
    if (y - rowH < FLOOR) newPage(true);
    text(String(i + 1), COL_NO, y, 9.5, regular, TEXT2);
    lines.forEach((ln, j) => text(ln, COL_TEST, y - j * 12, 9.5));
    textRight(money(Number(t.price_inr)), COL_AMT, y, 9.5);
    const sep = y - (lines.length - 1) * 12 - 6;
    if (i < tests.length - 1) hline(sep, 0.4);
    y -= rowH;
  });
  hline(y + 12, 0.6, RULE_STRONG);
  y -= 8;

  // Totals on the right, amount in words on the left.
  if (y - 130 < FLOOR) newPage(true);
  const labelX = RIGHT - 210;
  const totalsTop = y;
  const row = (label: string, value: string, strong = false, size = 9.5) => {
    text(label, labelX, y, size, strong ? bold : regular, strong ? INK : TEXT2);
    textRight(value, COL_AMT, y, size, strong ? bold : regular);
    y -= size + 7;
  };
  row("Subtotal", money(Number(inv.subtotal_inr)));
  if (discount > 0) row(`Discount${inv.discount_note ? ` (${inv.discount_note})` : ""}`.slice(0, 40), `- ${money(discount)}`);
  hline(y + 11, 0.5, RULE_STRONG, labelX, RIGHT);
  y -= 2;
  row("Total", `Rs. ${money(total)}`, true, 11);
  row("Paid", money(paid));
  if (refundDue > 0) row("Refund Due", `Rs. ${money(refundDue)}`, true, 10);
  else row(balance > 0 ? "Balance Due" : "Balance", `Rs. ${money(balance)}`, true, 10);
  const totalsBottom = y;

  let wy = totalsTop;
  text("Amount in words", M + 8, wy, 8, bold, TEXT2);
  wy -= 12;
  for (const ln of wrap(regular, rupeesInWords(total), 9, labelX - M - 40)) {
    text(ln, M + 8, wy, 9, regular, INK);
    wy -= 12;
  }
  y = Math.min(totalsBottom, wy) - 18;

  // Payments received.
  if (y - 40 - bundle.payments.length * 15 < FLOOR) newPage(true);
  text("PAYMENTS RECEIVED", M + 8, y, 8, bold, TEXT2);
  y -= 6;
  hline(y, 0.5, RULE_STRONG);
  y -= 14;
  if (!bundle.payments.length) {
    text("No payment received yet.", M + 8, y, 9, italic, MUTED);
    y -= 15;
  } else {
    for (const p of bundle.payments) {
      if (y < FLOOR) newPage(true);
      const amt = Number(p.amount_inr);
      text(fmtDate(p.received_at, true), M + 8, y, 9, regular, TEXT2);
      text(`${amt < 0 ? "Refund, " : ""}${PAYMENT_MODES.find((m) => m.value === p.mode)?.label ?? p.mode}`, M + 170, y, 9);
      if (p.reference) text(fit(regular, `Ref: ${p.reference}`, 9, COL_AMT - 90 - (M + 270)), M + 270, y, 9, regular, TEXT2);
      textRight(money(amt), COL_AMT, y, 9);
      y -= 15;
    }
  }

  // Every page: signatory, note and footer.
  pages.forEach((pg, i) => {
    page = pg;
    textRight("For Nova Diagnostics", RIGHT - 8, 112, 9, bold);
    hline(84, 0.6, TEXT2, RIGHT - 160, RIGHT - 8);
    textRight("Authorised Signatory", RIGHT - 8, 72, 8, regular, TEXT2);
    text("This is a computer-generated bill.", M + 8, 72, 7.5, italic, MUTED);
    if (withLetterhead) drawLetterheadFooter(pg, regular, M);
    if (pages.length > 1) textCenter(`Page ${i + 1} of ${pages.length}`, withLetterhead ? 14 : 72, 7, regular, MUTED);
  });

  return doc.save();
}
