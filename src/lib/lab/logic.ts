/**
 * Nova Lab result logic: age, normal-range choice, flags and calculated values.
 * Pure functions with no imports, so they can be tested on their own.
 */

export type Sex = "male" | "female" | "other";

export type RangeRow = {
  sex: "any" | "male" | "female";
  age_min_days: number;
  age_max_days: number;
  low: number | null;
  high: number | null;
  critical_low: number | null;
  critical_high: number | null;
  display_text: string | null;
  normal_values: string[];
};

export type Flag = "L" | "H" | "LL" | "HH" | "A" | null;

/** Age in days from years, months and days as written on the form. */
export function ageInDays(years?: number | null, months?: number | null, days?: number | null) {
  return Math.round((years ?? 0) * 365.25 + (months ?? 0) * 30.4375 + (days ?? 0));
}

/** "40 Y", "7 M 12 D", "3 D". */
export function formatAge(years?: number | null, months?: number | null, days?: number | null) {
  const parts: string[] = [];
  if (years) parts.push(`${years} Y`);
  if (months) parts.push(`${months} M`);
  if (days) parts.push(`${days} D`);
  return parts.join(" ") || "0 D";
}

/**
 * The range that fits this patient best: matching sex beats "any", and a
 * narrower age band beats a wider one.
 */
export function pickRange(ranges: RangeRow[], sex: Sex, ageDays: number): RangeRow | null {
  const fits = ranges.filter(
    (r) => ageDays >= r.age_min_days && ageDays < r.age_max_days && (r.sex === "any" || r.sex === sex),
  );
  if (fits.length === 0) return null;
  return fits.sort((a, b) => {
    const sexScore = Number(b.sex !== "any") - Number(a.sex !== "any");
    if (sexScore !== 0) return sexScore;
    return a.age_max_days - a.age_min_days - (b.age_max_days - b.age_min_days);
  })[0];
}

/** Text shown in the reference column. */
export function rangeText(r: RangeRow | null, decimals = 1) {
  if (!r) return "";
  if (r.display_text) return r.display_text;
  if (r.normal_values.length) return r.normal_values.join(" / ");
  const f = (n: number) => formatNumber(n, decimals);
  if (r.low != null && r.high != null) return `${f(r.low)} - ${f(r.high)}`;
  if (r.low != null) return `> ${f(r.low)}`;
  if (r.high != null) return `< ${f(r.high)}`;
  return "";
}

/** Parse a typed numeric result. Accepts "12.5", "1,20,000", "<0.5", ">200". */
export function parseNumeric(raw: string): number | null {
  const cleaned = raw.replace(/,/g, "").replace(/^[<>]=?\s*/, "").trim();
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) return null;
  return Number(cleaned);
}

export function flagFor(value: number | null, text: string, r: RangeRow | null): Flag {
  if (!r) return null;
  if (value == null) {
    if (r.normal_values.length && text.trim()) {
      const ok = r.normal_values.some((v) => v.trim().toLowerCase() === text.trim().toLowerCase());
      return ok ? null : "A";
    }
    return null;
  }
  if (r.critical_low != null && value < r.critical_low) return "LL";
  if (r.critical_high != null && value > r.critical_high) return "HH";
  if (r.low != null && value < r.low) return "L";
  if (r.high != null && value > r.high) return "H";
  return null;
}

export function flagLabel(flag: Flag) {
  switch (flag) {
    case "L":
      return "Low";
    case "H":
      return "High";
    case "LL":
      return "Critical low";
    case "HH":
      return "Critical high";
    case "A":
      return "Abnormal";
    default:
      return "";
  }
}

export function formatNumber(n: number, decimals: number) {
  return n.toLocaleString("en-IN", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

/* ---------- Calculated values ---------- */

type Token = { t: "num"; v: number } | { t: "ref"; v: string } | { t: "op"; v: string };

function tokenize(src: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === " ") {
      i++;
    } else if (c === "{") {
      const end = src.indexOf("}", i);
      if (end < 0) throw new Error("Missing }");
      out.push({ t: "ref", v: src.slice(i + 1, end).trim().toUpperCase() });
      i = end + 1;
    } else if (/[0-9.]/.test(c)) {
      let j = i;
      while (j < src.length && /[0-9.]/.test(src[j])) j++;
      out.push({ t: "num", v: Number(src.slice(i, j)) });
      i = j;
    } else if ("+-*/()^".includes(c)) {
      out.push({ t: "op", v: c });
      i++;
    } else {
      throw new Error(`Unexpected "${c}"`);
    }
  }
  return out;
}

/** Codes a formula reads, e.g. {TCHOL} - {HDL} gives ["TCHOL", "HDL"]. */
export function formulaRefs(formula: string): string[] {
  return tokenize(formula)
    .filter((t): t is { t: "ref"; v: string } => t.t === "ref")
    .map((t) => t.v);
}

/**
 * Evaluate a formula such as "{TCHOL} - {HDL} - {TG} / 5" with + - * / ^ and
 * brackets. No eval. Returns null if a value is missing or the result is not
 * a finite number (for example, division by zero).
 */
export function evaluateFormula(formula: string, values: Record<string, number | null | undefined>): number | null {
  const tokens = tokenize(formula);
  let pos = 0;
  const peek = () => tokens[pos];
  const take = () => tokens[pos++];

  function primary(): number | null {
    const tok = take();
    if (!tok) throw new Error("Formula ends early");
    if (tok.t === "num") return tok.v;
    if (tok.t === "ref") {
      const v = values[tok.v];
      return v == null || Number.isNaN(v) ? null : v;
    }
    if (tok.v === "(") {
      const v = expr();
      const close = take();
      if (!close || close.v !== ")") throw new Error("Missing )");
      return v;
    }
    if (tok.v === "-") {
      const v = power();
      return v == null ? null : -v;
    }
    throw new Error(`Unexpected "${tok.v}"`);
  }
  function power(): number | null {
    const base = primary();
    const p = peek();
    if (p && p.t === "op" && p.v === "^") {
      take();
      const exp = power();
      return base == null || exp == null ? null : base ** exp;
    }
    return base;
  }
  function term(): number | null {
    let v = power();
    for (let p = peek(); p && p.t === "op" && (p.v === "*" || p.v === "/"); p = peek()) {
      take();
      const r = power();
      v = v == null || r == null ? null : p.v === "*" ? v * r : v / r;
    }
    return v;
  }
  function expr(): number | null {
    let v = term();
    for (let p = peek(); p && p.t === "op" && (p.v === "+" || p.v === "-"); p = peek()) {
      take();
      const r = term();
      v = v == null || r == null ? null : p.v === "+" ? v + r : v - r;
    }
    return v;
  }

  const result = expr();
  if (pos !== tokens.length) throw new Error("Unexpected text at the end");
  return result != null && Number.isFinite(result) ? result : null;
}

/** Throws a readable message if the formula is malformed. */
export function checkFormula(formula: string) {
  const refs = formulaRefs(formula);
  const sample = Object.fromEntries(refs.map((r) => [r, 1]));
  evaluateFormula(formula, sample);
  return refs;
}

/* ---------- Money ---------- */

export function rupees(n: number | null | undefined) {
  return `₹${(n ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}
