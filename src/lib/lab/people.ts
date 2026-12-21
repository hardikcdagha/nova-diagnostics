/**
 * One patient list from three places: Nova Lab orders, reports uploaded
 * before Nova Lab (Released reports) and patient records (online bookings,
 * sign-ins, uploads). The same person is matched on mobile and name, so
 * "Mr. Shyamlal Varma" and "MR. SHYAMLAL VARMA" with one mobile are one patient.
 */

import { istDay } from "@/lib/format";
import { formatAge } from "./logic";
import { TITLE_SEX } from "./titles";

export { defaultTitle, titleYears, withTitle } from "./titles";
import { staffSupabase as db } from "@/lib/supabase/staffClient";

/** Name for matching: no titles, case, punctuation or extra spaces. */
export function normName(name: string) {
  return name
    .toLowerCase()
    .replace(/\b(mr|mrs|ms|miss|dr|baby|master|smt|shri|kum|km)\b\.?/g, " ")
    .replace(/[^a-z\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** "ved bhanushali" or "VED BHANUSHALI" becomes "Ved Bhanushali"; initials like "S.K" stay capitals. */
export function properName(name: string) {
  return name
    .trim()
    .replace(/\s+/g, " ")
    .split(" ")
    .map((w) =>
      /^[A-Za-z]{1,3}(\.[A-Za-z]{1,3})+\.?$/.test(w)
        ? w.toUpperCase()
        : w
            .split(/([.'-])/)
            .map((part) => (/^[A-Za-z]/.test(part) ? part.charAt(0).toUpperCase() + part.slice(1).toLowerCase() : part))
            .join(""),
    )
    .join(" ");
}

/**
 * The sex given by a title at the start of a name ("Mr Navin Shah" -> male,
 * "Mrs Bharti Lodaya" or "Miss Riya" -> female), or null when there is none.
 */
export function sexFromTitle(name: string): "male" | "female" | null {
  const first = name.trim().split(/[\s.]+/)[0] ?? "";
  if (!first || name.trim().length <= first.length) return null; // still typing the title
  for (const [re, sex] of TITLE_SEX) if (re.test(first)) return sex;
  return null;
}

/** How each title is written on the report. */
const TITLE_FORM: Record<string, string> = {
  mr: "Mr.", mrs: "Mrs.", ms: "Ms.", miss: "Miss", master: "Master", mast: "Master",
  shri: "Shri", shree: "Shri", sri: "Shri", smt: "Smt.", shrimati: "Smt.", kumari: "Kumari", kum: "Kumari", km: "Kumari", kumary: "Kumari",
};

/**
 * A patient's name as saved and printed: the title kept in its usual form and
 * each word capitalised. "mr chetan mota" -> "Mr. Chetan Mota", "MRS BHARTI
 * LODAYA" -> "Mrs. Bharti Lodaya"; a name without a title is just tidied.
 */
export function patientName(name: string) {
  const t = name.trim().replace(/\s+/g, " ");
  const m = t.match(/^([A-Za-z]+)\.?\s+(.+)$/);
  const form = m ? TITLE_FORM[m[1].toLowerCase()] : undefined;
  return form ? `${form} ${properName(m![2])}` : properName(t);
}

/** The name without a leading Mr / Mrs / Miss / Master etc. ("Mr. Navin Shah" -> "Navin Shah"). */
export function stripTitle(name: string) {
  const t = name.trim();
  const m = t.match(/^([A-Za-z]+)\.?\s+(.+)$/);
  if (m && TITLE_SEX.some(([re]) => re.test(m[1]))) return m[2].trim();
  return t;
}

/**
 * A referring doctor's name as saved: "Dr" in front and each word capitalised.
 * "heena dagha", "dr. heena dagha" and "DR HEENA DAGHA" all become "Dr Heena Dagha".
 * A place ("shree hospital") gets no "Dr" unless it was typed with one.
 */
export function doctorName(raw: string) {
  const rest = raw.trim().replace(/^(dr|doctor)\b\.?\s*/i, "").trim();
  if (rest && rest === raw.trim() && PLACE.test(rest)) return properName(rest);
  return rest ? `Dr ${properName(rest)}` : "";
}
const PLACE = /\b(hospitals?|clinics?|polyclinic|nursing home|health ?care|medical cent(?:re|er)|labs?|laborator(?:y|ies)|pathology|diagnostics?)\b/i;

/** Whole years from a YYYY-MM-DD birthdate to today (India time). */
export function yearsFromDob(dob: string) {
  const today = istDay();
  const [by, bm, bd] = dob.split("-").map(Number);
  const [ty, tm, td] = today.split("-").map(Number);
  if (!by || !bm || !bd || dob > today) return null;
  return ty - by - (tm < bm || (tm === bm && td < bd) ? 1 : 0);
}

export const mobile10 = (m: string | null | undefined) => {
  const d = (m ?? "").replace(/\D/g, "");
  return d.length >= 10 ? d.slice(-10) : null;
};

export const personKey = (name: string, mobile: string | null | undefined) => `${mobile10(mobile) ?? "-"}|${normName(name)}`;

/**
 * An entry without a usable mobile (missing or mistyped) joins the patient
 * with the same name, but only when exactly one such patient has a mobile,
 * so two different people who share a name are never merged.
 */
export function foldNoMobile<T>(m: Map<string, T>, merge: (into: T, from: T) => void) {
  for (const key of [...m.keys()]) {
    if (!key.startsWith("-|")) continue;
    const name = key.slice(2);
    const same = [...m.keys()].filter((k) => k !== key && !k.startsWith("-|") && k.slice(k.indexOf("|") + 1) === name);
    if (same.length !== 1) continue;
    merge(m.get(same[0])!, m.get(key)!);
    m.delete(key);
  }
}

export type UploadedReport = {
  current_chart?: PatientRecord | null;
  id: string;
  report_number: string;
  patient_id: string | null;
  patient_name: string;
  patient_mobile: string | null;
  patient_email: string | null;
  /** Present once the report-details migrations are applied. */
  patient_sex?: string | null;
  patient_dob?: string | null;
  patient_address?: string | null;
  patient_age?: number | null;
  test_name: string | null;
  report_date: string | null;
  status: string;
  file_path?: string | null;
  created_at: string;
};
export type PatientRecord = { family_mobile_changed_at?: string | null; online?: boolean; address?:string|null; id: string; full_name: string; mobile: string | null; email: string | null; age: number | null; gender: string | null; date_of_birth: string | null; created_at: string };

export const RECORD_COLUMNS = "id, full_name, mobile, email, age, gender, date_of_birth, created_at, family_mobile_changed_at";
export const CURRENT_CHART = `current_chart:patients!patient_id(${RECORD_COLUMNS})`;
export const REPORT_COLUMNS = `id, report_number, patient_id, patient_name, patient_mobile, patient_email, test_name, report_date, status, file_path, created_at, ${CURRENT_CHART}`;

// Project the current contact into search and repeat-order forms. Never
// rewrite who received an old report, or adopt a relative's contact.
export function patientRecordKey(record: PatientRecord) {
  return record.family_mobile_changed_at ? "patient:" + record.id : personKey(record.full_name, record.mobile);
}
export function currentContact(chart: PatientRecord | null | undefined, id: string | null | undefined,
  name: string, mobile: string | null, dob?: string | null, sex?: string | null) {
  if (chart?.family_mobile_changed_at && chart.id === id && normName(name) && normName(chart.full_name) === normName(name)
    && (!dob || !chart.date_of_birth || dob === chart.date_of_birth)
    && (!sex || !chart.gender || sex === chart.gender)) {
    return { key: patientRecordKey(chart), mobile: chart.mobile, record: chart };
  }
  return { key: personKey(name, mobile), mobile, record: null };
}

/** Search filters for uploaded reports and patient records; null when the term is a lab number. */
export function filtersFor(term: string) {
  const s = term.replace(/[,()"\\%*:]/g, " ").trim();
  const digits = s.replace(/\D/g, "");
  if (/^\d{6}-\d*$/.test(s)) return null;
  const byMobile = digits.length >= 4 && digits.length >= s.replace(/\s/g, "").length - 2;
  return {
    reports: byMobile ? `patient_mobile.ilike.%${digits}%` : `patient_name.ilike.%${s}%,report_number.ilike.%${s}%`,
    records: byMobile ? `mobile.ilike.%${digits}%` : `full_name.ilike.%${s}%`,
  };
}

// Accounts are suggestions only. In particular, a profile ID must never
// be used as a clinical patient_id, even when names or phone numbers match.
export async function onlineProfiles(term: string, profileKey?: string): Promise<PatientRecord[]> {
  if (!profileKey && term.trim().length < 2) return [];
  const { data, error } = await db.rpc("nova_directory", { term, profile_key: profileKey ?? null });
  if (error || !Array.isArray(data)) return [];
  return data.filter((r) => r.online === true) as PatientRecord[];
}

export const portalKey = (id: string) => "online:" + id;
// A fresh tab reads the fragment once. Within registration, the router
// uses a search parameter to pick another person without reloading.
export const portalHref = (id: string, source: "patients" | "register") =>
  "/admin/lab/register/" + (source === "patients" ? "#" : "?") + "portal=" + encodeURIComponent(id);

export async function onlinePerson(key: string): Promise<PersonDetails> {
  const [p] = await onlineProfiles("",key);
  if (!p || p.id !== key) throw Error("This online profile is no longer available. Search again.");
  return {
    patientId: null, name:p.full_name, dob:p.date_of_birth ?? "", years:p.age == null?"":String(p.age),
    months:"",days:"",sex:p.gender ?? "",mobile:p.mobile ?? "", email:p.email ?? "",address:p.address ?? ""
  };
}

// Keep distinct people separate. Suppress an online duplicate only when
// the existing entry already holds these same contact and personal details.
export function duplicatesProfile(p:PatientRecord, name:string, mobile:string|null,
  email?:string|null, dob?:string|null, sex?:string|null, address?:string|null, age?:number|null) {
  return Boolean(p.email && p.email.trim().toLowerCase()===email?.trim().toLowerCase()
    && personKey(p.full_name,p.mobile)===personKey(name,mobile)
    && (!p.date_of_birth || p.date_of_birth===dob) && (!p.gender || p.gender===sex)
    && (!p.address || p.address===address) && (p.date_of_birth || p.age==null || p.age===age));
}

/** Uploaded reports and patient records matching a search (or the most recent ones). */
export async function loadOtherSources(term: string, limits = { reports: 300, records: 100 }) {
  const f = term.trim() ? filtersFor(term) : { reports: null, records: null };
  if (f === null) return { reports: [] as UploadedReport[], records: [] as PatientRecord[] };
  const reportsQuery = (cols: string) => {
    let q = db.from("reports").select(cols).order("created_at", { ascending: false }).limit(limits.reports);
    if (f.reports) q = q.or(f.reports);
    return q;
  };
  let pq = db.from("patients").select(RECORD_COLUMNS).order("created_at", { ascending: false }).limit(limits.records);
  if (f.records) pq = pq.or(f.records);
  // Gender, birthdate and address on reports exist once their migrations are applied; fall back without them.
  const [first, p, profiles] = await Promise.all([reportsQuery(`${REPORT_COLUMNS}, patient_sex, patient_dob, patient_address, patient_age`), pq, onlineProfiles(term)]);
  let r = first;
  if (r.error) r = await reportsQuery(`${REPORT_COLUMNS}, patient_sex`);
  if (r.error) r = await reportsQuery(REPORT_COLUMNS);
  const records = (p.data ?? []) as PatientRecord[];
  const reports = (r.data ?? []) as unknown as UploadedReport[];
  // A patient's web profile can still contain the retired number. Keep
  // the current staff record as the suggestion when all identifiers agree.
  const suggestions = profiles.filter(profile =>
    !records.some(rec => rec.family_mobile_changed_at && rec.email && rec.date_of_birth
      && rec.email.trim().toLowerCase() === profile.email?.trim().toLowerCase()
      && rec.date_of_birth === profile.date_of_birth && normName(rec.full_name) === normName(profile.full_name)
      && (!profile.gender || !rec.gender || rec.gender === profile.gender)) &&
    !records.some(rec => duplicatesProfile(profile,rec.full_name,rec.mobile,rec.email,rec.date_of_birth,rec.gender,null,rec.age)) &&
    !reports.some(rep => duplicatesProfile(profile,rep.patient_name,rep.patient_mobile,rep.patient_email,rep.patient_dob,rep.patient_sex,rep.patient_address,rep.patient_age)));
  return { reports, records: [...records,...suggestions] };
}

type VisitLike = {
  patient_id?: string | null;
  current_chart?: PatientRecord | null;
  id: string;
  patient_name: string;
  email?:string|null;
  address?:string|null;
  date_of_birth?:string|null;
  mobile: string | null;
  visit_date: string;
  age_years: number | null;
  age_months: number | null;
  age_days: number | null;
  sex: string;
};

export type QuickPerson = {
  key: string;
  name: string;
  detail: string;
  mobile: string | null;
  last: string;
  visits: number;
  reports: number;
  /** Where "new order" for this person starts. */
  orderHref: string;
};

/** Lightweight merged list for the top search and the New order popup. */
export function mergeQuick(visits: VisitLike[], reports: UploadedReport[], records: PatientRecord[]): QuickPerson[] {
  const m = new Map<string, QuickPerson & { hasVisit: boolean }>();
  for (const v of visits) {
    const { key, mobile } = currentContact(v.current_chart,v.patient_id,v.patient_name,v.mobile,v.date_of_birth,v.sex);
    const p = m.get(key);
    if (p) {
      p.visits += 1;
      continue;
    }
    m.set(key, {
      key,
      name: v.patient_name,
      detail: [formatAge(v.age_years, v.age_months, v.age_days), v.sex, mobile].filter(Boolean).join(" · "),
      mobile,
      last: v.visit_date,
      visits: 1,
      reports: 0,
      orderHref: `/admin/lab/register/?from=${v.id}`,
      hasVisit: true,
    });
  }
  const recById = new Map(records.filter(r=>!r.online).map((r) => [r.id, r]));
  for (const r of reports) {
    const { key, mobile, record } = currentContact(r.current_chart,r.patient_id,r.patient_name,r.patient_mobile,r.patient_dob,r.patient_sex);
    const p = m.get(key);
    const date = r.report_date ?? istDay(r.created_at);
    if (p) {
      p.reports += 1;
      if (date > p.last) p.last = date;
      continue;
    }
    // Only this person's own record, not a relative's that shares the family mobile.
    const linked = r.patient_id ? recById.get(r.patient_id) : undefined;
    const rec = record ?? (linked && patientRecordKey(linked) === key ? linked : undefined);
    m.set(key, {
      key,
      name: r.patient_name,
      detail: [rec?.age != null ? `${rec.age} Y` : "", rec?.gender ?? r.patient_sex ?? "", mobile].filter(Boolean).join(" · "),
      mobile,
      last: date,
      visits: 0,
      reports: 1,
      orderHref: rec
        ? `/admin/lab/register/?patient=${rec.id}`
        : `/admin/lab/register/?${new URLSearchParams({
            name: r.patient_name,
            ...(mobile10(r.patient_mobile) ? { mobile: mobile10(r.patient_mobile)! } : {}),
            ...(r.patient_sex ? { sex: r.patient_sex } : {}),
            ...(r.patient_age != null ? { age: String(r.patient_age) } : {}),
            ...(r.patient_dob ? { dob: r.patient_dob } : {}),
            ...(r.patient_address ? { address: r.patient_address } : {}),
          })}`,
      hasVisit: false,
    });
  }
  for (const rec of records) {
    if (rec.online) {
      if (visits.some(v=>duplicatesProfile(rec,v.patient_name,v.mobile,v.email,v.date_of_birth,v.sex,v.address,v.age_years))) continue;
      const key=portalKey(rec.id);
      m.set(key, {key, name:rec.full_name,mobile:rec.mobile,detail:["Online profile",rec.age!=null ? rec.age+" Y" : "",rec.gender,rec.mobile].filter(Boolean).join(" · "),
        last:istDay(rec.created_at),visits:0,reports:0,orderHref:portalHref(rec.id, "register"),hasVisit:false});
      continue;
    }
    const key = patientRecordKey(rec);
    if (m.has(key)) continue;
    m.set(key, {
      key,
      name: rec.full_name,
      detail: [rec.age != null ? `${rec.age} Y` : "", rec.gender ?? "", rec.mobile].filter(Boolean).join(" · ") || "Patient record",
      mobile: rec.mobile,
      last: istDay(rec.created_at),
      visits: 0,
      reports: 0,
      orderHref: `/admin/lab/register/?patient=${rec.id}`,
      hasVisit: false,
    });
  }
  foldNoMobile(m, (into, from) => {
    into.visits += from.visits;
    into.reports += from.reports;
    if (from.last > into.last) into.last = from.last;
  });
  return [...m.values()].sort((a, b) => b.last.localeCompare(a.last));
}

export const countText = (visits: number, reports: number) =>
  [visits ? `${visits} visit${visits === 1 ? "" : "s"}` : "", reports ? `${reports} report${reports === 1 ? "" : "s"}` : ""].filter(Boolean).join(" · ") || "No reports yet";

/** A listed patient's details, to fill in a form. Blank where nothing is known. */
export type PersonDetails = { patientId: string | null; name: string; years: string; months: string; days: string; sex: string; mobile: string; email: string; address: string; dob: string };

/**
 * Details of a patient picked from the suggestions: their latest order, with any gaps filled from
 * their own patient record and reports. A relative on the same mobile is never mixed in.
 */
export async function loadPerson(hit: QuickPerson): Promise<PersonDetails> {
  const qs = new URLSearchParams(hit.orderHref.split("?")[1] ?? "");
  const portal = qs.get("portal");
  if (portal) return onlinePerson(portal);
  const text = (x: unknown) => (x == null ? "" : String(x));
  const out: PersonDetails = { patientId: qs.get("patient"), name: hit.name, years: text(qs.get("age")), months: "", days: "", sex: text(qs.get("sex")), mobile: text(hit.mobile), email: "", address: text(qs.get("address")), dob: text(qs.get("dob")) };
  const from = qs.get("from");
  if (from) {
    const { data, error } = await db.from("lab_visits").select("*").eq("id", from).maybeSingle();
    if (error || !data) throw new Error("Couldn't load this patient's details. Check your connection and try again.");
    const v = data as Record<string, unknown>;
    Object.assign(out, { patientId: (v.patient_id as string) ?? null, name: text(v.patient_name), years: text(v.age_years), months: text(v.age_months), days: text(v.age_days), sex: text(v.sex), mobile: text(v.mobile), email: text(v.email), address: text(v.address), dob: text(v.date_of_birth) });
  }
  const m = mobile10(out.mobile);
  const link = out.patientId ? `patient_id.eq.${out.patientId}` : m ? `patient_mobile.eq.${m}` : "";
  const records = db.from("patients").select(RECORD_COLUMNS).order("created_at");
  const [rec, reps] = await Promise.all([
    out.patientId ? records.eq("id", out.patientId) : m ? records.eq("mobile", m).limit(20) : Promise.resolve({ data: [], error: null }),
    link ? db.from("reports").select("patient_name, patient_address, patient_dob, patient_sex, patient_age, patient_email").or(link).order("created_at", { ascending: false }).limit(30) : Promise.resolve({ data: [], error: null }),
  ]);
  // Without the link, saving could leave the order with the wrong patient record.
  if (rec.error) throw new Error("Couldn't load this patient's details. Check your connection and try again.");
  const same = (n: string) => normName(n) === normName(out.name);
  const own = ((rec.data ?? []) as PatientRecord[]).find((r) => same(r.full_name));
  const reports = ((reps.data ?? []) as unknown as Array<Record<string, unknown> & { patient_name: string }>).filter((r) => same(r.patient_name));
  const report = (k: string) => text(reports.find((r) => r[k] != null && r[k] !== "")?.[k]);
  return {
    ...out,
    patientId: out.patientId ?? own?.id ?? null,
    years: out.years || out.months || out.days ? out.years : text(own?.age) || report("patient_age"),
    sex: out.sex || text(own?.gender) || report("patient_sex"),
    mobile: text(currentContact(own,out.patientId,out.name,out.mobile,out.dob,out.sex).mobile) || text(own?.mobile),
    email: out.email || text(own?.email) || report("patient_email"),
    address: out.address || report("patient_address"),
    dob: out.dob || text(own?.date_of_birth) || report("patient_dob"),
  };
}
