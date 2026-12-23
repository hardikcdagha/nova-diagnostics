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

/** Age assumed when none was given (age is optional): an adult, so adult normal ranges apply. */
export const UNKNOWN_AGE_DAYS = Math.round(30 * 365.25);

/** Age in days from years, months and days as written on the form; an adult when no age was given. */
export function ageInDays(years?: number | null, months?: number | null, days?: number | null) {
  if (years == null && months == null && days == null) return UNKNOWN_AGE_DAYS;
  return Math.round((years ?? 0) * 365.25 + (months ?? 0) * 30.4375 + (days ?? 0));
}

/** "40 Y", "7 M 12 D", "3 D"; empty when no age was given. */
export function formatAge(years?: number | null, months?: number | null, days?: number | null) {
  if (years == null && months == null && days == null) return "";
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

/**
 * The lab shows no reference values for urine, stool and semen examinations
 * (on the order, the report or the patient's results). The ranges stay in the
 * test master, where they still mark a result as high, low or abnormal.
 * Urine sugar and acetone inside a blood sugar test keep theirs.
 */
export const hidesReference = (panelName: string | null | undefined, parameterCode: string) =>
  /\b(urine|stool|semen)\b/i.test(panelName ?? "") || /^(U|ST|SEM)_(?!SUG_|ACE_)/.test(parameterCode);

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

const PLAIN_NUMBER = /^([<>]=?\s*)?(\d+)(\.\d*)?$/;

/** Puts Indian commas in a number as typed: "200000" reads "2,00,000". Anything else stays as it is. */
export function groupDigits(text: string) {
  const m = PLAIN_NUMBER.exec(text.replace(/,/g, ""));
  return m ? `${m[1] ?? ""}${m[2].replace(/(\d)(?=(\d\d)+\d$)/g, "$1,")}${m[3] ?? ""}` : text;
}

/** Takes the commas out of a typed number again. Words keep theirs. */
export function ungroupDigits(text: string) {
  const plain = text.replace(/,/g, "");
  return !plain || PLAIN_NUMBER.test(plain) ? plain : text;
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

type Token = { t: "num"; v: number } | { t: "ref"; v: string } | { t: "op"; v: string } | { t: "fn"; v: string };

/** Functions a formula may call. if(test, then[, else]) leaves the value blank when there is no else. */
const FUNCTIONS = new Set(["IF", "MIN", "MAX", "ABS", "ROUND"]);

/**
 * Values every formula can read besides parameter codes: the patient's age in
 * years and sex as 1 or 0, for formulas such as eGFR.
 */
export const FORMULA_CONTEXT = ["AGE", "FEMALE", "MALE"] as const;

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
    } else if (/[A-Za-z]/.test(c)) {
      let j = i;
      while (j < src.length && /[A-Za-z]/.test(src[j])) j++;
      const name = src.slice(i, j).toUpperCase();
      if (!FUNCTIONS.has(name)) throw new Error(`Unknown function "${src.slice(i, j)}". Put parameter codes in braces, like {HB}`);
      out.push({ t: "fn", v: name });
      i = j;
    } else if ((c === "<" || c === ">") && src[i + 1] === "=") {
      out.push({ t: "op", v: c + "=" });
      i += 2;
    } else if ("+-*/()^,<>".includes(c)) {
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
 * Evaluate a formula such as "{TCHOL} - {HDL} - {TG} / 5" with + - * / ^,
 * brackets, comparisons (< > <= >=) and if/min/max/abs/round. No eval.
 * Returns null if a value is missing or the result is not a finite number
 * (for example, division by zero).
 */
export function evaluateFormula(formula: string, values: Record<string, number | null | undefined>): number | null {
  const tokens = tokenize(formula);
  let pos = 0;
  const peek = () => tokens[pos];
  const take = () => tokens[pos++];
  const isOp = (v: string) => {
    const p = peek();
    return Boolean(p && p.t === "op" && p.v === v);
  };
  const expect = (v: string) => {
    const tok = take();
    if (!tok || tok.t !== "op" || tok.v !== v) throw new Error(`Missing ${v}`);
  };

  function call(name: string): number | null {
    expect("(");
    const args: Array<number | null> = [];
    if (!isOp(")")) {
      args.push(compare());
      while (isOp(",")) {
        take();
        args.push(compare());
      }
    }
    expect(")");
    const need = (n: number, m = n) => {
      if (args.length < n || args.length > m) throw new Error(`${name.toLowerCase()}() takes ${n === m ? n : `${n} or ${m}`} values`);
    };
    if (name === "IF") {
      need(2, 3);
      if (args[0] == null) return null;
      return args[0] !== 0 ? args[1] : (args[2] ?? null);
    }
    if (name === "ABS" || name === "ROUND") {
      need(1);
      return args[0] == null ? null : name === "ABS" ? Math.abs(args[0]) : Math.round(args[0]);
    }
    if (args.length < 2) throw new Error(`${name.toLowerCase()}() takes 2 or more values`);
    if (args.some((a) => a == null)) return null;
    return name === "MIN" ? Math.min(...(args as number[])) : Math.max(...(args as number[]));
  }
  function primary(): number | null {
    const tok = take();
    if (!tok) throw new Error("Formula ends early");
    if (tok.t === "num") return tok.v;
    if (tok.t === "fn") return call(tok.v);
    if (tok.t === "ref") {
      const v = values[tok.v];
      return v == null || Number.isNaN(v) ? null : v;
    }
    if (tok.v === "(") {
      const v = compare();
      expect(")");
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
    if (isOp("^")) {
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
  function compare(): number | null {
    const v = expr();
    const p = peek();
    if (p && p.t === "op" && ["<", ">", "<=", ">="].includes(p.v)) {
      take();
      const r = expr();
      if (v == null || r == null) return null;
      return Number(p.v === "<" ? v < r : p.v === ">" ? v > r : p.v === "<=" ? v <= r : v >= r);
    }
    return v;
  }

  const result = compare();
  if (pos !== tokens.length) throw new Error("Unexpected text at the end");
  return result != null && Number.isFinite(result) ? result : null;
}

/** Throws a readable message if the formula is malformed. Returns the parameter codes it reads. */
export function checkFormula(formula: string) {
  const refs = formulaRefs(formula);
  const sample = Object.fromEntries(refs.map((r) => [r, 1]));
  evaluateFormula(formula, sample);
  return refs.filter((r) => !(FORMULA_CONTEXT as readonly string[]).includes(r));
}

/** Formula values for the patient: age in years and sex flags. */
export function formulaContext(ageDays: number, sex: string): Record<string, number> {
  return { AGE: ageDays / 365.25, FEMALE: sex === "female" ? 1 : 0, MALE: sex === "male" ? 1 : 0 };
}

/* ---------- Differential count ---------- */

/** Parameters that make up a differential leucocyte count, which must add up to 100%. */
export const DIFFERENTIAL_CODES = ["NEUT", "LYMPH", "MONO", "EOS", "BASO", "BAND", "MYELO", "META", "BLAST", "ATYP"];

/**
 * Checks a differential count. Returns null when fewer than three parts are
 * entered (nothing to check), otherwise the total and whether it is 100.
 */
export function differentialTotal(values: Array<{ code: string; value: number | null }>) {
  const parts = values.filter((x) => DIFFERENTIAL_CODES.includes(x.code));
  const entered = parts.filter((x) => x.value != null);
  if (parts.length < 3 || entered.length < 3) return null;
  const total = Math.round(entered.reduce((n, x) => n + (x.value as number), 0) * 10) / 10;
  // The five usual cells must be entered; bands, blasts and the like are optional.
  const missing = parts.filter((x) => x.value == null && DIFFERENTIAL_CODES.indexOf(x.code) < 5).length;
  const complete = missing === 0;
  return { total, complete, ok: complete && Math.abs(total - 100) < 0.05, missing };
}

export function differentialMessage(d: { total: number; complete: boolean; ok: boolean; missing: number }) {
  const t = formatNumber(d.total, d.total % 1 ? 1 : 0);
  if (d.ok) return `${t}% · adds up`;
  const gap = Math.round(Math.abs(100 - d.total) * 10) / 10;
  const diff = d.total < 100 ? `${formatNumber(gap, gap % 1 ? 1 : 0)}% short` : `${formatNumber(gap, gap % 1 ? 1 : 0)}% over`;
  return d.complete ? `${t}% · ${diff}` : `${t}% so far · ${d.missing} still blank`;
}

/* ---------- Money ---------- */

export function rupees(n: number | null | undefined) {
  return `₹${(n ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}
