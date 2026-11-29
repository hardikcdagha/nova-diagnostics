/**
 * Code 128 (set B) barcode encoder. Every handheld scanner reads it, and lab
 * numbers like 261129-001 fit easily. Returns bar widths in modules, which the
 * label draws as an SVG. No dependency.
 */

// Bar/space widths for each Code 128 symbol value 0..106 (106 = stop, 7 elements).
const PATTERNS = [
  "212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312", "132212", "221213",
  "221312", "231212", "112232", "122132", "122231", "113222", "123122", "123221", "223211", "221132",
  "221231", "213212", "223112", "312131", "311222", "321122", "321221", "312212", "322112", "322211",
  "212123", "212321", "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313",
  "231113", "231311", "112133", "112331", "132131", "113123", "113321", "133121", "313121", "211331",
  "231131", "213113", "213311", "213131", "311123", "311321", "331121", "312113", "312311", "332111",
  "314111", "221411", "431111", "111224", "111422", "121124", "121421", "141122", "141221", "112214",
  "112412", "122114", "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111",
  "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112", "421211", "212141",
  "214121", "412121", "111143", "111341", "131141", "114113", "114311", "411113", "411311", "113141",
  "114131", "311141", "411131", "211412", "211214", "211232", "2331112",
];
const START_B = 104;
const STOP = 106;

/** Widths alternating bar, space, bar... starting with a bar. Throws on characters outside ASCII 32-126. */
export function code128B(text: string): number[] {
  const values: number[] = [START_B];
  for (const ch of text) {
    const c = ch.charCodeAt(0);
    if (c < 32 || c > 126) throw new Error(`Can't encode "${ch}" in a barcode`);
    values.push(c - 32);
  }
  const checksum = values.reduce((sum, v, i) => sum + v * (i === 0 ? 1 : i), 0) % 103;
  values.push(checksum, STOP);
  return values.flatMap((v) => PATTERNS[v].split("").map(Number));
}

/** SVG markup for a barcode, with a 10-module quiet zone on each side. */
export function barcodeSvg(text: string, height = 40): { viewBox: string; rects: Array<{ x: number; w: number }>; width: number; height: number } {
  const widths = code128B(text);
  const quiet = 10;
  let x = quiet;
  const rects: Array<{ x: number; w: number }> = [];
  widths.forEach((w, i) => {
    if (i % 2 === 0) rects.push({ x, w });
    x += w;
  });
  const width = x + quiet;
  return { viewBox: `0 0 ${width} ${height}`, rects, width, height };
}
