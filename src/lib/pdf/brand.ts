/**
 * The Nova letterhead for PDFs made in the app (reports and bills): the
 * centred NOVA logo drawn as vector shapes, and the address footer, matching
 * the letterhead the lab already prints on. Shared so every document looks
 * the same.
 */
import { rgb, type PDFFont, type PDFPage } from "pdf-lib";

export const LAB = {
  name: "Nova Diagnostics",
  address: "Shop No. 27, Daffodils CHS, Plot No 1-1 & 1-2, Sector-14, Vashi, Navi Mumbai - 400703, Maharashtra, India",
  contactLine: "Tel: +91 8433706778  /  Call: +91 8898989096   •   Email: contact@novadiagnosticslab.com",
};

const TEXT2 = rgb(0.27, 0.27, 0.27);
const MUTED = rgb(0.42, 0.42, 0.42);
const RULE_STRONG = rgb(0.17, 0.17, 0.17);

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

export type BrandFonts = { regular: PDFFont; italic: PDFFont };

/** Letters spread evenly across a width (like the logo's "D I A G N O S T I C S"). */
function spaced(page: PDFPage, str: string, x: number, y: number, width: number, size: number, font: PDFFont) {
  const chars = [...str];
  const total = chars.reduce((n, ch) => n + font.widthOfTextAtSize(ch, size), 0);
  const gap = chars.length > 1 ? (width - total) / (chars.length - 1) : 0;
  let cx = x;
  for (const ch of chars) {
    page.drawText(ch, { x: cx, y, size, font, color: TEXT2 });
    cx += font.widthOfTextAtSize(ch, size) + gap;
  }
}

/** The NOVA / DIAGNOSTICS / Committed to Care! logo, top-left corner at (x, top). */
export function drawLogo(page: PDFPage, fonts: BrandFonts, x: number, top: number, width: number) {
  const k = width / LOGO.width;
  const at = { x: x - LOGO.ox * k, y: top + LOGO.oy * k, scale: k };
  for (const letter of [LOGO.N, LOGO.V, LOGO.A]) for (const d of letter.paths) page.drawSvgPath(d, { ...at, color: letter.color, borderWidth: 0 });
  page.drawSvgPath(LOGO.A.counter, { ...at, color: rgb(1, 1, 1), borderWidth: 0 });
  page.drawEllipse({ x: x + (LOGO.O.cx - LOGO.ox) * k, y: top - (LOGO.O.cy - LOGO.oy) * k, xScale: LOGO.O.r * k, yScale: LOGO.O.r * k, borderColor: LOGO.O.color, borderWidth: LOGO.O.stroke * k });
  const below = top - LOGO.height * k;
  spaced(page, "DIAGNOSTICS", x + 0.5, below - 12, width - 1, 9.5, fonts.regular);
  const slogan = "Committed to Care!";
  const sw = fonts.italic.widthOfTextAtSize(slogan, 7);
  const sx = x + (width - sw) / 2;
  page.drawText(slogan, { x: sx, y: below - 22.5, size: 7, font: fonts.italic, color: MUTED });
  const ly = below - 20.2;
  page.drawLine({ start: { x: x + 2, y: ly }, end: { x: sx - 5, y: ly }, thickness: 0.45, color: MUTED });
  page.drawLine({ start: { x: sx + sw + 5, y: ly }, end: { x: x + width - 2, y: ly }, thickness: 0.45, color: MUTED });
}

/** Header of every page: the logo, centred. The page content starts below HEADER_BOTTOM. */
export const HEADER_BOTTOM_OFFSET = 98;
export function drawLetterheadHeader(page: PDFPage, fonts: BrandFonts) {
  const { width } = page.getSize();
  const lw = 150;
  drawLogo(page, fonts, (width - lw) / 2, page.getSize().height - 26, lw);
}

/** Footer of every page: a rule, the address, then phone and email. Content stays above y = 62. */
export function drawLetterheadFooter(page: PDFPage, regular: PDFFont, margin = 36) {
  const { width } = page.getSize();
  page.drawLine({ start: { x: margin, y: 56 }, end: { x: width - margin, y: 56 }, thickness: 0.6, color: RULE_STRONG });
  for (const [line, y] of [
    [LAB.address, 41],
    [LAB.contactLine, 29],
  ] as const) {
    page.drawText(line, { x: (width - regular.widthOfTextAtSize(line, 8)) / 2, y, size: 8, font: regular, color: TEXT2 });
  }
}

/** Rectangle with rounded corners, outline only; top-left corner at (x, top). */
export function drawRoundedBox(page: PDFPage, x: number, top: number, w: number, h: number, r: number, color = rgb(0.55, 0.55, 0.55), thickness = 0.7) {
  page.drawSvgPath(`M${r} 0 H${w - r} A${r} ${r} 0 0 1 ${w} ${r} V${h - r} A${r} ${r} 0 0 1 ${w - r} ${h} H${r} A${r} ${r} 0 0 1 0 ${h - r} V${r} A${r} ${r} 0 0 1 ${r} 0 Z`, {
    x,
    y: top,
    borderColor: color,
    borderWidth: thickness,
  });
}
