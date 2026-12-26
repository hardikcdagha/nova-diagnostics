/**
 * The signed-in patient's own verified Nova Lab results, from the
 * patient_lab_history() database function (published, ready reports linked to
 * their account, verified email or approved family access).
 */
import { hidesReference } from "@/lib/lab/logic";
import { patientSupabase } from "@/lib/supabase/patientClient";

export type PatientResult = {
  parameter_id: string;
  code: string;
  name: string;
  department: string | null;
  panel: string | null;
  test: string;
  result_type: "numeric" | "text" | "option" | "memo" | "calculated";
  decimals: number;
  unit: string | null;
  value_text: string | null;
  value_num: number | null;
  ref_low: number | null;
  ref_high: number | null;
  ref_text: string | null;
  flag: "L" | "H" | "LL" | "HH" | "A" | null;
  comment: string | null;
  interpretation: string | null;
  verified_at: string | null;
};

export type PatientVisit = {
  visit_id: string;
  lab_no: string;
  visit_date: string;
  published_at: string | null;
  patient_name: string;
  person_key: string;
  age_years: number | null;
  age_months: number | null;
  age_days: number | null;
  sex: string;
  doctor_name: string | null;
  report_number: string;
  results: PatientResult[];
};

export type TrendPoint = { date: string; value: number; flag: PatientResult["flag"]; low: number | null; high: number | null; lab_no: string };

/** null when the feature isn't set up yet (database function missing). */
export async function loadLabHistory(): Promise<PatientVisit[] | null> {
  const res = await patientSupabase.rpc("patient_lab_history");
  if (res.error) {
    if (!/Could not find the function|schema cache|does not exist/i.test(res.error.message)) console.error("[results]", res.error.message);
    return null;
  }
  // As on the printed report, urine, stool and semen examinations show no reference values.
  return ((res.data ?? []) as PatientVisit[]).map((v) => ({
    ...v,
    results: v.results.map((r) => (hidesReference(r.panel, r.code) ? { ...r, ref_low: null, ref_high: null, ref_text: null } : r)),
  }));
}

export const isNumeric = (r: PatientResult) => r.value_num != null && (r.result_type === "numeric" || r.result_type === "calculated");

export function displayValue(r: PatientResult) {
  if (isNumeric(r)) {
    return Number(r.value_num).toLocaleString("en-IN", { minimumFractionDigits: r.decimals, maximumFractionDigits: r.decimals });
  }
  // As on the printed report, a number saved before the parameter became a picklist or text still shows.
  return r.value_text ?? (r.value_num != null ? String(Number(r.value_num)) : "");
}

/** Recheck access on return to an open tab, including after revocation. */
export function watchLabHistory(onChange: (rows: PatientVisit[] | null) => void) {
  let active = true;
  let pending = false;
  async function refresh() {
    if (pending || document.hidden) return;
    pending = true;
    const rows = await loadLabHistory().catch(() => null);
    pending = false;
    if (active) onChange(rows);
  }
  void refresh();
  const timer = window.setInterval(refresh, 60000);
  window.addEventListener("focus", refresh);
  document.addEventListener("visibilitychange", refresh);
  return () => {
    active = false;
    window.clearInterval(timer);
    window.removeEventListener("focus", refresh);
    document.removeEventListener("visibilitychange", refresh);
  };
}

/** Same person, same parameter, oldest first. The key is shared with the report picker. */
export function trendFor(visits: PatientVisit[], person: string, parameterId: string): TrendPoint[] {
  return visits
    .filter((v) => v.person_key === person)
    .flatMap((v) =>
      v.results
        .filter((r) => r.parameter_id === parameterId && isNumeric(r))
        .map((r) => ({ date: v.published_at ?? v.visit_date, value: Number(r.value_num), flag: r.flag, low: r.ref_low, high: r.ref_high, lab_no: v.lab_no })),
    )
    .sort((a, b) => a.date.localeCompare(b.date));
}

export function flagWord(flag: PatientResult["flag"]) {
  switch (flag) {
    case "L":
      return "Low";
    case "H":
      return "High";
    case "LL":
      return "Very low";
    case "HH":
      return "Very high";
    case "A":
      return "Outside normal";
    default:
      return "Normal";
  }
}

export function shortDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
}
