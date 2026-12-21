/**
 * Patient titles (Mr. / Mrs. / Miss / Master ...): the sex each one gives,
 * and the one a patient gets from their sex and age. No database code here,
 * so the report and bill PDFs can use it.
 */

/** Titles staff type before a patient's name, and the sex each one means. */
export const TITLE_SEX: Array<[RegExp, "male" | "female"]> = [
  [/^(mr|master|mast|shri|shree|sri)\.?$/i, "male"],
  [/^(mrs|ms|miss|smt|shrimati|kumari|kum|km|kumar[iy])\.?$/i, "female"],
];

/** Any title at the start of a name, including ones that don't give the sex (Dr, Baby, B/O). */
const LEAD_TITLE = /^(mr|mrs|ms|miss|master|mast|shri|shree|sri|smt|shrimati|kumari|kum|km|kumar[iy]|dr|baby|b\/o)(\.\s*|\s+)(?=\S)/i;

/** Use the given name and surname for a patient avatar, excluding honorifics. */
export function patientInitials(name: string, email: string) {
  const plain = name.trim().replace(LEAD_TITLE, "").trim();
  const parts = (plain || email.split("@")[0]).split(/[\s._-]+/).filter(Boolean);
  const first = Array.from(parts[0] ?? "")[0] ?? "";
  const last = parts.length > 1 ? Array.from(parts[parts.length - 1])[0] : "";
  return (first + last).toUpperCase() || "N";
}

/**
 * The title a patient gets from their sex and age when none was typed:
 * Mr. / Master (boys under 18) and Mrs. / Miss (girls under 18). None for Other.
 */
export function defaultTitle(sex: string | null | undefined, years: number | null | undefined): string | null {
  const young = (limit: number) => years != null && years < limit;
  if (sex === "male") return young(18) ? "Master" : "Mr.";
  if (sex === "female") return young(18) ? "Miss" : "Mrs.";
  return null;
}

/**
 * The name with a title in front, for the order and the report.
 *   "Hardik Dagha", male          -> "Mr. Hardik Dagha"
 *   "Mr. Aarav Shah", male, 17 y  -> "Master Aarav Shah"
 * When age is missing keep an existing title consistent with the recorded sex.
 * A name that already starts with Dr, Baby etc. keeps it.
 */
export function withTitle(name: string, sex: string | null | undefined, years: number | null | undefined, replace: "none" | "opposite" | "any" = years == null ? "opposite" : "any") {
  const t = name.trim();
  if (!t) return name;
  const want = defaultTitle(sex, years);
  const m = t.match(LEAD_TITLE);
  if (!m) return want ? `${want} ${t}` : t;
  if (replace === "none" || !want) return t;
  const had = TITLE_SEX.find(([re]) => re.test(m[1]))?.[1] ?? null;
  if (!had) return t; // Dr, Baby: keep
  const rest = t.slice(m[0].length);
  if (replace === "any" || had !== sex) return `${want} ${rest}`;
  return t;
}

/** Whole years for choosing a title: an infant's months or days count as 0. */
export function titleYears(years: number | string | null | undefined, months?: number | string | null, days?: number | string | null) {
  if (years !== null && years !== undefined && years !== "") return Number(years);
  return months || days ? 0 : null;
}
