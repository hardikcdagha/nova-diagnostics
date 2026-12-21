/**
 * Nova Lab data access for the staff portal. Everything goes through the
 * signed-in staff session; row security in the database allows staff only.
 */
import { istDay } from "@/lib/format";
import { staffSupabase as db } from "@/lib/supabase/staffClient";
import { labNoFilters } from "./labNo";
import { ageInDays, flagFor, pickRange, rangeText } from "./logic";
import type { DoctorTestPct } from "./referral";
import type {
  LabCentre,
  LabDoctor,
  LabInvoice,
  LabPanel,
  LabParameter,
  LabPayment,
  LabPriceList,
  LabResult,
  LabTest,
  LabVisit,
  LabVisitTest,
  PaymentMode,
} from "./types";

export class LabError extends Error {}

/** Turn a database error into a sentence staff can act on. */
export function explain(error: { message?: string; code?: string } | null | undefined, fallback: string): string {
  const m = error?.message ?? "";
  if (/relation .* does not exist|schema cache|Could not find the (table|function)/i.test(m)) {
    return "Nova Lab isn't set up in the database yet. Ask for the Nova Lab migration to be applied.";
  }
  if (m.includes("NOVA_PROFILE_CHANGED")) return "Check the patient’s name, email, mobile, date of birth and sex against the online profile. Select it again before saving.";
  if (m.includes("NOVA_PATIENT_AMBIGUOUS")) return "The patient register has conflicting details. Check the existing records in Patients before trying again.";
  if (m.includes("NOVA_ORDER_CHANGED")) return "This order changed while the report was being prepared. Reload and check the patient before publishing.";
  if (/pathologist/i.test(m)) return m;
  if (/cannot be (changed|deleted)|Add a refund/i.test(m)) return m;
  if (/duplicate key/i.test(m)) return "That code is already used. Choose another.";
  if (/violates foreign key/i.test(m)) return "This is still used elsewhere, so it can't be removed. Mark it inactive instead.";
  if (/Staff only|row-level security/i.test(m)) return "Your account isn't allowed to do this.";
  if (/JWT expired|invalid JWT|refresh token|not authenticated|PGRST301|PGRST303/i.test(`${m} ${error?.code ?? ""}`)) return `${fallback} Your sign-in has expired. Sign out, sign in again, then reload this page.`;
  if (/Failed to fetch|NetworkError|Load failed|fetch failed|timed? ?out/i.test(m)) return `${fallback} The database couldn't be reached. Check the internet connection and try again.`;
  return m ? `${fallback} (${m})` : fallback;
}

function must<T>(res: { data: T | null; error: { message?: string; code?: string } | null }, fallback: string): T {
  if (res.error) {
    console.error("[lab]", res.error.message);
    throw new LabError(explain(res.error, fallback));
  }
  return res.data as T;
}

/* ---------- Master ---------- */

export type Master = {
  parameters: LabParameter[];
  panels: LabPanel[];
  tests: LabTest[];
  doctors: LabDoctor[];
  priceLists: LabPriceList[];
  centres: LabCentre[];
};

export async function loadMaster(): Promise<Master> {
  const [parameters, panels, tests, doctors, priceLists, centres] = await Promise.all([
    db.from("lab_parameters").select("*, lab_reference_ranges(*)").order("sort_order").order("name"),
    db.from("lab_panels").select("*, lab_panel_parameters(parameter_id, position, subheading)").order("sort_order").order("name"),
    db.from("lab_tests").select("*, lab_test_components(id, panel_id, parameter_id, position), lab_test_prices(price_list_id, price_inr)").order("sort_order").order("name"),
    db.from("lab_doctors").select("*").order("name"),
    db.from("lab_price_lists").select("*").order("is_default", { ascending: false }).order("name"),
    db.from("lab_centres").select("*").order("name"),
  ]);
  return {
    parameters: must(parameters, "Couldn't load parameters."),
    panels: must(panels, "Couldn't load panels."),
    tests: must(tests, "Couldn't load tests."),
    doctors: must(doctors, "Couldn't load doctors."),
    priceLists: must(priceLists, "Couldn't load price lists."),
    centres: must(centres, "Couldn't load centres."),
  };
}

export async function saveParameter(p: Partial<LabParameter> & { code: string; name: string }, ranges: Array<Omit<import("./types").LabRange, "id" | "parameter_id">>) {
  const { lab_reference_ranges: _ignored, ...row } = p;
  void _ignored;
  const saved = must(
    await db.from("lab_parameters").upsert(row, { onConflict: "id" }).select("id").single(),
    "Couldn't save the parameter.",
  ) as { id: string };
  must(await db.from("lab_reference_ranges").delete().eq("parameter_id", saved.id), "Couldn't update the normal ranges.");
  if (ranges.length) {
    must(
      await db.from("lab_reference_ranges").insert(ranges.map((r) => ({ ...r, parameter_id: saved.id }))),
      "Couldn't save the normal ranges.",
    );
  }
  return saved.id;
}

export async function savePanel(p: Partial<LabPanel> & { code: string; name: string }, items: Array<{ parameter_id: string; subheading: string | null }>) {
  const { lab_panel_parameters: _ignored, ...row } = p;
  void _ignored;
  const saved = must(await db.from("lab_panels").upsert(row, { onConflict: "id" }).select("id").single(), "Couldn't save the panel.") as { id: string };
  must(await db.from("lab_panel_parameters").delete().eq("panel_id", saved.id), "Couldn't update the panel's parameters.");
  if (items.length) {
    must(
      await db.from("lab_panel_parameters").insert(items.map((it, i) => ({ panel_id: saved.id, parameter_id: it.parameter_id, position: i + 1, subheading: it.subheading }))),
      "Couldn't save the panel's parameters.",
    );
  }
  return saved.id;
}

export async function saveTest(
  t: Partial<LabTest> & { code: string; name: string },
  components: Array<{ panel_id: string | null; parameter_id: string | null }>,
  prices: Array<{ price_list_id: string; price_inr: number }>,
) {
  const { lab_test_components: _c, lab_test_prices: _p, ...row } = t;
  void _c;
  void _p;
  const saved = must(await db.from("lab_tests").upsert(row, { onConflict: "id" }).select("id").single(), "Couldn't save the test.") as { id: string };
  must(await db.from("lab_test_components").delete().eq("test_id", saved.id), "Couldn't update what the test includes.");
  if (components.length) {
    must(
      await db.from("lab_test_components").insert(components.map((c, i) => ({ ...c, test_id: saved.id, position: i + 1 }))),
      "Couldn't save what the test includes.",
    );
  }
  must(await db.from("lab_test_prices").delete().eq("test_id", saved.id), "Couldn't update the price lists.");
  if (prices.length) {
    must(await db.from("lab_test_prices").insert(prices.map((p) => ({ ...p, test_id: saved.id }))), "Couldn't save the price lists.");
  }
  return saved.id;
}

export async function saveDoctor(d: Partial<LabDoctor> & { name: string }) {
  return (must(await db.from("lab_doctors").upsert(d, { onConflict: "id" }).select("*").single(), "Couldn't save the doctor.") as LabDoctor);
}

/**
 * Doctors' own cuts on particular tests: doctor id → (test id → %).
 * status "missing": the doctor-test-rates update isn't applied yet, so the
 * map is empty and cuts work out exactly as before. status "error": the
 * cuts couldn't be loaded; callers must not show or save money worked out
 * from the empty map as if it were right.
 */
export type DoctorTestRates = { rates: Map<string, DoctorTestPct>; status: "ok" | "missing" | "error" };

// Only a table that really isn't there counts as "missing"; a passing schema-cache error (PGRST002) is an "error".
const isMissingTable = (e: { message?: string; code?: string }) => e.code === "PGRST205" || e.code === "42P01" || /relation .* does not exist|Could not find the table/i.test(e.message ?? "");

export async function loadDoctorTestRates(doctorId?: string): Promise<DoctorTestRates> {
  const rates = new Map<string, DoctorTestPct>();
  const page = 1000; // the API returns at most 1,000 rows a request, so read every page
  // Each page starts after the last id read (not at an offset), so rows removed meanwhile can't make it skip any.
  for (let after: string | null = null; ; ) {
    let q = db.from("lab_doctor_test_rates").select("id, doctor_id, test_id, cut_pct").order("id").limit(page);
    if (doctorId) q = q.eq("doctor_id", doctorId);
    if (after) q = q.gt("id", after);
    const { data, error } = await q;
    if (error) {
      console.error("[lab]", error.message);
      return { rates: new Map(), status: isMissingTable(error) ? "missing" : "error" };
    }
    const rows = (data ?? []) as Array<{ id: string; doctor_id: string; test_id: string; cut_pct: number }>;
    for (const r of rows) {
      const m = rates.get(r.doctor_id) ?? new Map<string, number>();
      m.set(r.test_id, Number(r.cut_pct));
      rates.set(r.doctor_id, m);
    }
    if (rows.length < page) return { rates, status: "ok" };
    after = rows[rows.length - 1].id;
  }
}

const isMissingFunction = (e: { message?: string; code?: string }) => e.code === "PGRST202" || e.code === "42883" || /Could not find the function|function .* does not exist/i.test(e.message ?? "");

/**
 * Make one doctor's own cuts exactly `next` (test id → %) in one step: the
 * database adds, changes and removes rows together or not at all
 * (lab_set_doctor_test_rates, migration 20261206000000). Until that update is
 * applied, the rows are changed one request at a time as before. Orders
 * already made keep their saved cut.
 */
export async function saveDoctorTestRates(doctorId: string, next: DoctorTestPct) {
  const res = await db.rpc("lab_set_doctor_test_rates", { p_doctor: doctorId, p_rates: [...next.entries()].map(([test_id, cut_pct]) => ({ test_id, cut_pct })) });
  if (!res.error || !isMissingFunction(res.error)) {
    // A dropped connection leaves it unknown whether the save went through, so don't say nothing changed.
    if (res.error && /Failed to fetch|NetworkError|Load failed|fetch failed|timed? ?out/i.test(res.error.message ?? "")) {
      console.error("[lab]", res.error.message);
      throw new LabError("The connection dropped, so it isn't known whether the test cuts were saved. Close and open the doctor again to check them before saving again.");
    }
    must(res, "Couldn't save the test cuts. They weren't changed, so you can try again.");
    return;
  }
  // Fallback while the one-step save isn't applied: compare with the rows as they are now.
  const current = await loadDoctorTestRates(doctorId);
  if (current.status !== "ok") throw new LabError("Couldn't save the test cuts. They weren't changed, so you can try again.");
  const before = current.rates.get(doctorId) ?? new Map<string, number>();
  const upserts = [...next.entries()].filter(([t, v]) => before.get(t) !== v).map(([test_id, cut_pct]) => ({ doctor_id: doctorId, test_id, cut_pct }));
  const removed = [...before.keys()].filter((t) => !next.has(t));
  const partly = "Couldn't save all the test cuts. Open the doctor again to check them, then save again.";
  if (upserts.length) must(await db.from("lab_doctor_test_rates").upsert(upserts, { onConflict: "doctor_id,test_id" }), partly);
  if (removed.length) must(await db.from("lab_doctor_test_rates").delete().eq("doctor_id", doctorId).in("test_id", removed), partly);
}

export async function savePriceList(p: Partial<LabPriceList> & { name: string }) {
  return must(await db.from("lab_price_lists").upsert(p, { onConflict: "id" }).select("*").single(), "Couldn't save the price list.") as LabPriceList;
}

export async function saveCentre(c: Partial<LabCentre> & { name: string }) {
  return must(await db.from("lab_centres").upsert(c, { onConflict: "id" }).select("*").single(), "Couldn't save the centre.") as LabCentre;
}

/* ---------- Registration ---------- */

export type RegisterInput = {
  online_profile_id?: string;
  patient_id?: string | null;
  patient_name: string;
  age_years?: number | null;
  age_months?: number | null;
  age_days?: number | null;
  /** Saved once the birthdate migration is applied; ignored before that. */
  date_of_birth?: string | null;
  sex: string;
  mobile?: string | null;
  email?: string | null;
  address?: string | null;
  doctor_id?: string | null;
  doctor_name?: string | null;
  centre_id?: string | null;
  sample_source: "lab" | "home" | "outside";
  home_collection_id?: string | null;
  priority: "routine" | "urgent";
  clinical_notes?: string | null;
  collected: boolean;
  price_list_id?: string | null;
  tests: Array<{ test_id: string; price_inr: number }>;
  discount_inr: number;
  discount_note?: string | null;
  bill_to: "patient" | "account";
  account_name?: string | null;
  payment?: { amount_inr: number; mode: PaymentMode; reference?: string | null } | null;
};

export async function registerVisit(input: RegisterInput) {
  return must(await db.rpc("lab_register_visit", { p: input }), "Couldn't save the registration. Nothing was saved, so you can try again.") as {
    visit_id: string;
    lab_no: string;
    bill_no: string;
  };
}

/** An order can be made with a chosen lab number once migration 20261220120000 is applied. */
export async function registerVisitAs(input: RegisterInput, labNo: string) {
  const res = await db.rpc("lab_register_visit_as", { p: input, p_lab_no: labNo });
  // The function's own messages about the number are written for staff.
  if (res.error?.code === "P0001" && /number|format|already used/i.test(res.error.message)) throw new LabNoTaken(res.error.message);
  return must(res, "Couldn't save the registration. Nothing was saved, so you can try again.") as Awaited<ReturnType<typeof registerVisit>>;
}

/** The chosen lab number can't be used; nothing was saved. */
export class LabNoTaken extends LabError {}

/** The lab number the next order from this referrer would get, or null when it can't be told (or the migration isn't applied). */
export async function peekLabNo(doctorId: string | null): Promise<string | null> {
  const res = await db.rpc("lab_peek_lab_no", { p_doctor: doctorId });
  return res.error ? null : (res.data as string);
}

/** Why a new order can't have this lab number; "" when it is free. */
export async function labNoProblem(doctorId: string | null, labNo: string): Promise<string> {
  const res = await db.rpc("lab_lab_no_problem", { p_doctor: doctorId, p_lab_no: labNo });
  return res.error ? "" : ((res.data as string | null) ?? "");
}

/**
 * The patient record for a name and mobile, as registration finds it
 * (lab_register_visit): same mobile and same name, else a new record.
 */
export async function linkPatient(p: { name: string; mobile: string; email: string | null; years: number | null; sex: string }): Promise<string> {
  const failed = "Couldn't link the patient's record.";
  const found = must(await db.from("patients").select("id, full_name").eq("mobile", p.mobile).order("created_at"), failed) as Array<{ id: string; full_name: string }>;
  const same = found.find((x) => x.full_name.trim().toLowerCase() === p.name.trim().toLowerCase());
  if (same) return same.id;
  const row = { full_name: p.name.trim(), mobile: p.mobile, email: p.email, normalized_mobile: p.mobile, source: "lab_registration", age: p.years, gender: p.sex };
  return (must(await db.from("patients").insert(row).select("id").single(), failed) as { id: string }).id;
}

/**
 * After an order's sex or age changes: the normal range and flag kept with each
 * result already entered, which are what the report prints.
 */
export async function refreshRanges(bundle: VisitBundle) {
  const v = bundle.visit;
  const days = ageInDays(v.age_years, v.age_months, v.age_days);
  const changed = bundle.results.flatMap((r) => {
    const p = bundle.parameters[r.parameter_id];
    if (!p || (r.value_num == null && !r.value_text?.trim())) return [];
    const range = pickRange(p.lab_reference_ranges ?? [], v.sex, days);
    const num = r.value_num == null ? null : Number(r.value_num);
    const next = { ref_low: range?.low ?? null, ref_high: range?.high ?? null, ref_text: rangeText(range, p.decimals) || null, flag: flagFor(num, r.value_text ?? "", range) };
    if ((r.ref_text || null) === next.ref_text && (r.flag ?? null) === next.flag) return [];
    return [{ id: r.id, value_text: r.value_text, value_num: r.value_num, unit: r.unit, comment: r.comment, status: r.status, ...next }];
  });
  if (changed.length) await saveResults(changed);
}

/* ---------- Worklist ---------- */

export type WorklistRow = LabVisit & {
  lab_visit_tests: Array<Pick<LabVisitTest, "test_name" | "status">>;
  lab_results: Array<Pick<LabResult, "status">>;
  lab_invoices: Array<Pick<LabInvoice, "id" | "total_inr">> | Pick<LabInvoice, "id" | "total_inr"> | null;
};

export const WORKLIST_LIMIT = 300;

export async function loadWorklist(opts: { from: string; to: string; search?: string }) {
  let q = db
    .from("lab_visits")
    .select("*, lab_visit_tests(test_name, status), lab_results(status), lab_invoices(id, total_inr)")
    .order("created_at", { ascending: false })
    .limit(WORKLIST_LIMIT);
  const s = opts.search?.replace(/[,()"\\%*:]/g, " ").trim();
  if (s) {
    // One to three digits can only be a lab number; more could also be part of a mobile.
    q = q.or(/^\d{1,3}$/.test(s) ? labNoFilters(s).concat(`lab_no.eq.${s}`).join(",") : [...labNoFilters(s), `lab_no.ilike.%${s}%`, `patient_name.ilike.%${s}%`, `mobile.ilike.%${s}%`].join(","));
  } else {
    q = q.gte("visit_date", opts.from).lte("visit_date", opts.to);
  }
  const rows = must(await q, "Couldn't load the worklist.") as WorklistRow[];
  const invoiceIds = rows.flatMap((r) => (Array.isArray(r.lab_invoices) ? r.lab_invoices : r.lab_invoices ? [r.lab_invoices] : [])).map((i) => i.id);
  let balances: Record<string, number> = {};
  if (invoiceIds.length) {
    const b = must(await db.from("lab_invoice_balances").select("invoice_id, balance_inr").in("invoice_id", invoiceIds), "Couldn't load balances.") as Array<{
      invoice_id: string;
      balance_inr: number;
    }>;
    balances = Object.fromEntries(b.filter((x) => x.balance_inr != null && Number.isFinite(Number(x.balance_inr))).map((x) => [x.invoice_id, Number(x.balance_inr)]));
  }
  return { rows, balances };
}

/* ---------- Visit ---------- */

export type VisitBundle = {
  visit: LabVisit;
  tests: LabVisitTest[];
  results: LabResult[];
  parameters: Record<string, LabParameter>;
  panels: Record<string, LabPanel>;
  invoice: LabInvoice | null;
  payments: LabPayment[];
  balance: number;
};

export async function loadVisit(id: string): Promise<VisitBundle> {
  const visit = must(await db.from("lab_visits").select("*").eq("id", id).maybeSingle(), "Couldn't load this visit.") as LabVisit | null;
  if (!visit) throw new LabError("This visit wasn't found. It may have been removed.");
  const [tests, results, invoice] = await Promise.all([
    db.from("lab_visit_tests").select("*").eq("visit_id", id).order("position"),
    db.from("lab_results").select("*").eq("visit_id", id).order("position"),
    db.from("lab_invoices").select("*").eq("visit_id", id).maybeSingle(),
  ]);
  const testRows = must(tests, "Couldn't load tests.") as LabVisitTest[];
  // Results of a test taken off the order stay in its record, but aren't worked on or printed.
  const off = new Set(testRows.filter((t) => t.status === "cancelled").map((t) => t.id));
  const resultRows = (must(results, "Couldn't load results.") as LabResult[]).filter((r) => !off.has(r.visit_test_id));
  const paramIds = [...new Set(resultRows.map((r) => r.parameter_id))];
  const panelIds = [...new Set(resultRows.map((r) => r.panel_id).filter(Boolean))] as string[];
  const [params, panels] = await Promise.all([
    paramIds.length ? db.from("lab_parameters").select("*, lab_reference_ranges(*)").in("id", paramIds) : Promise.resolve({ data: [], error: null }),
    panelIds.length ? db.from("lab_panels").select("*, lab_panel_parameters(parameter_id, position, subheading)").in("id", panelIds) : Promise.resolve({ data: [], error: null }),
  ]);
  const inv = must(invoice, "Couldn't load the bill.") as LabInvoice | null;
  let payments: LabPayment[] = [];
  let balance = 0;
  if (inv) {
    payments = must(await db.from("lab_payments").select("*").eq("invoice_id", inv.id).order("received_at"), "Couldn't load payments.") as LabPayment[];
    balance = Math.round((Number(inv.total_inr) - payments.reduce((s, p) => s + Number(p.amount_inr), 0)) * 100) / 100;
  }
  return {
    visit,
    tests: testRows,
    results: resultRows,
    parameters: Object.fromEntries((must(params, "Couldn't load parameters.") as LabParameter[]).map((p) => [p.id, p])),
    panels: Object.fromEntries((must(panels, "Couldn't load panels.") as LabPanel[]).map((p) => [p.id, p])),
    invoice: inv,
    payments,
    balance,
  };
}

export async function saveResults(rows: Array<Pick<LabResult, "id" | "value_text" | "value_num" | "unit" | "ref_low" | "ref_high" | "ref_text" | "flag" | "comment" | "status">>) {
  // Eight at a time: a 30-value CBC + lipid + LFT saves in a few seconds instead of half a minute.
  for (let i = 0; i < rows.length; i += 8) {
    const batch = rows.slice(i, i + 8);
    const res = await Promise.all(
      batch.map((r) => {
        const { id, ...rest } = r;
        return db.from("lab_results").update(rest).eq("id", id);
      }),
    );
    for (const r of res) must(r, "Couldn't save a result. Your other changes may have been saved; reload to check.");
  }
}

export async function setResultStatus(ids: string[], status: "entered" | "verified") {
  if (!ids.length) return;
  must(await db.from("lab_results").update({ status }).in("id", ids), status === "verified" ? "Couldn't verify the results." : "Couldn't update the results.");
}

export async function updateVisit(id: string, patch: Partial<LabVisit>) {
  must(await db.from("lab_visits").update(patch).eq("id", id), "Couldn't update the visit.");
}

/** Changes an order's lab number. The database function holds the rules (format, reach, no repeats) and returns the saved number. */
export async function changeLabNo(id: string, labNo: string): Promise<string> {
  const res = await db.rpc("lab_change_lab_no", { p_visit: id, p_lab_no: labNo });
  if (res.error) {
    console.error("[lab] change lab number", res.error.message);
    if (/Could not find the function|schema cache/i.test(res.error.message ?? "")) {
      throw new LabError("Changing lab numbers needs one database update first (20261211180000).");
    }
    if (res.error.code === "42501") throw new LabError("You don't have access to change this. Sign in again.");
    // The function's own messages (P0001, P0002) are written for staff.
    if (res.error.code === "P0001" || res.error.code === "P0002") throw new LabError(res.error.message);
    throw new LabError("The lab number couldn't be changed. Check your connection and try again.");
  }
  return res.data as string;
}

export async function addPayment(invoiceId: string, amount: number, mode: PaymentMode, reference: string | null) {
  must(await db.from("lab_payments").insert({ invoice_id: invoiceId, amount_inr: amount, mode, reference }), "Couldn't record the payment.");
}

export async function updateInvoice(id: string, patch: Partial<Pick<LabInvoice, "discount_inr" | "discount_note" | "bill_to" | "account_name">>) {
  must(await db.from("lab_invoices").update(patch).eq("id", id), "Couldn't update the bill.");
}

type TestParts = { id: string; name: string; lab_test_components: Array<{ panel_id: string | null; parameter_id: string | null; position: number }> };

/**
 * Adds tests to an order, takes others off and changes prices, then works the
 * bill out again with its discount.
 * Added tests get the same empty results as at registration. A test with
 * results is marked cancelled, so they stay on record; one with none is
 * removed. Each step reads what is saved now, so it is safe to run again if
 * the connection drops part-way.
 */
export async function changeOrderTests(visitId: string, remove: string[], add: Array<{ test_id: string; price_inr: number }>, bill: { prices: Array<{ id: string; price_inr: number }>; discount_inr: number; discount_note: string | null }) {
  const readTests = async () => must(await db.from("lab_visit_tests").select("*").eq("visit_id", visitId).order("position"), "Couldn't load the tests.") as LabVisitTest[];
  const before = await readTests();
  const todo = add.filter((a) => !before.some((t) => t.test_id === a.test_id && t.status !== "cancelled"));

  // A released order goes back to the worklist until its report is published again.
  if (todo.length || remove.length) must(await db.from("lab_visits").update({ status: "in_progress" }).eq("id", visitId).in("status", ["published", "ready"]), "Couldn't update the order.");

  if (todo.length) {
    const parts = must(await db.from("lab_tests").select("id, name, lab_test_components(panel_id, parameter_id, position)").in("id", todo.map((a) => a.test_id)), "Couldn't load the test.") as TestParts[];
    const comps = parts.flatMap((t) => t.lab_test_components);
    const panelIds = [...new Set(comps.map((c) => c.panel_id).filter(Boolean))] as string[];
    const inPanels = (panelIds.length ? must(await db.from("lab_panel_parameters").select("panel_id, parameter_id, position").in("panel_id", panelIds), "Couldn't load the test.") : []) as Array<{ panel_id: string; parameter_id: string; position: number }>;
    const paramIds = [...new Set([...inPanels.map((x) => x.parameter_id), ...comps.map((c) => c.parameter_id)].filter(Boolean))] as string[];
    const params = (paramIds.length ? must(await db.from("lab_parameters").select("id, unit").in("id", paramIds), "Couldn't load the test.") : []) as Array<{ id: string; unit: string | null }>;
    const unit = new Map(params.map((p) => [p.id, p.unit]));
    let position = Math.max(0, ...before.map((t) => t.position));

    for (const a of todo) {
      const test = parts.find((t) => t.id === a.test_id);
      if (!test) throw new LabError("That test is no longer in the test master. Reload the page.");
      // Taken off earlier and wanted again: bring the same line back, with any results it had.
      const old = before.find((t) => t.test_id === a.test_id);
      const line = old ?? (must(await db.from("lab_visit_tests").insert({ visit_id: visitId, test_id: test.id, test_name: test.name, price_inr: a.price_inr, position: ++position, status: "cancelled" }).select("*").single(), `Couldn't add ${test.name}.`) as LabVisitTest);
      const rows = test.lab_test_components.flatMap((c) =>
        c.panel_id
          ? inPanels.filter((x) => x.panel_id === c.panel_id).map((x) => ({ parameter_id: x.parameter_id, panel_id: c.panel_id, position: c.position * 1000 + x.position }))
          : c.parameter_id
            ? [{ parameter_id: c.parameter_id, panel_id: null, position: c.position * 1000 }]
            : [],
      );
      if (rows.length) {
        must(
          await db.from("lab_results").upsert(
            rows.map((r) => ({ ...r, visit_id: visitId, visit_test_id: line.id, unit: unit.get(r.parameter_id) ?? null })),
            { onConflict: "visit_test_id,parameter_id", ignoreDuplicates: true },
          ),
          `Couldn't add ${test.name}.`,
        );
      }
      // Only now is it on the order: stopping before this leaves nothing half added.
      must(await db.from("lab_visit_tests").update({ status: "ordered", price_inr: a.price_inr, test_name: test.name }).eq("id", line.id), `Couldn't add ${test.name}.`);
    }
  }

  if (remove.length) {
    const results = must(await db.from("lab_results").select("visit_test_id, status").eq("visit_id", visitId).in("visit_test_id", remove), "Couldn't remove the test.") as Array<Pick<LabResult, "visit_test_id" | "status">>;
    const used = remove.filter((id) => results.some((r) => r.visit_test_id === id && r.status !== "pending"));
    const unused = remove.filter((id) => !used.includes(id));
    if (unused.length) must(await db.from("lab_visit_tests").delete().eq("visit_id", visitId).in("id", unused), "Couldn't remove the test.");
    if (used.length) {
      must(await db.from("lab_visit_tests").update({ status: "cancelled" }).eq("visit_id", visitId).in("id", used), "Couldn't remove the test.");
      must(await db.from("lab_results").delete().eq("visit_id", visitId).in("visit_test_id", used).eq("status", "pending"), "Couldn't remove the test.");
    }
  }

  for (const p of bill.prices) must(await db.from("lab_visit_tests").update({ price_inr: p.price_inr }).eq("visit_id", visitId).eq("id", p.id), "Couldn't change a price.");

  const subtotal = (await readTests()).filter((t) => t.status !== "cancelled").reduce((s, t) => s + Number(t.price_inr), 0);
  const failed = "The tests are changed but the bill isn't. Save again to finish.";
  // A discount can't be more than the bill.
  must(await db.from("lab_invoices").update({ subtotal_inr: subtotal, discount_inr: Math.min(bill.discount_inr, subtotal), discount_note: bill.discount_note }).eq("visit_id", visitId), failed);
}

export async function isPathologist(): Promise<boolean> {
  const res = await db.rpc("lab_is_pathologist");
  return !res.error && res.data === true;
}

/* ---------- Publishing ---------- */

function reportNumber() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const buf = new Uint8Array(6);
  crypto.getRandomValues(buf);
  return `NOVA-${istDay().slice(0, 4)}-${Array.from(buf, (b) => chars[b % chars.length]).join("")}`;
}

async function linkToken() {
  const buf = new Uint8Array(40);
  crypto.getRandomValues(buf);
  const raw = btoa(String.fromCharCode(...buf)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
  const hashBuf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw));
  const hash = Array.from(new Uint8Array(hashBuf), (b) => b.toString(16).padStart(2, "0")).join("");
  return { raw, hash };
}

/**
 * Publish a finished report the same way the Upload report page does: PDF in
 * the private "reports" bucket, a reports row with a secure link token, then
 * the visit is marked published. Returns what the WhatsApp message needs.
 */
export async function publishReport(bundle: VisitBundle, pdf: Uint8Array, testLabel: string) {
  const { data: sessionData } = await db.auth.getSession();
  const session = sessionData.session;
  if (!session) throw new LabError("Your session has ended. Sign in again and retry.");
  const v = bundle.visit;
  // A mobile isn't needed to publish: without one the report is printed, downloaded or emailed instead.

  const number = reportNumber();
  const { raw, hash } = await linkToken();
  const filePath = `${number}/${v.lab_no}.pdf`;
  const blob = new Blob([pdf as BlobPart], { type: "application/pdf" });
  const up = await db.storage.from("reports").upload(filePath, blob, { contentType: "application/pdf", upsert: false });
  if (up.error) {
    console.error("[lab] upload", up.error.message);
    throw new LabError("The PDF couldn't be uploaded. Check your connection and try again.");
  }
  // Commit the ready report, the visit and its account delivery together.
  const { data: reportId, error } = await db.rpc("nova_publish_lab_report", {
    p: {
      visit_id: v.id, previous: v.report_id, updated_at: v.updated_at, lab_no: v.lab_no,
      patient_id: v.patient_id, name: v.patient_name, mobile: v.mobile, email: v.email,
      number, label: testLabel, hash, token: raw,
    },
  });
  if (error || !reportId) {
    // A lost response can follow a committed transaction. Never delete a
    // published PDF on a network failure with an unknown outcome.
    if (error?.code && /^[0-9A-Z]{5}$/.test(error.code)) await db.storage.from("reports").remove([filePath]);
    throw new LabError(explain(error, "Check the order’s publication status before trying again."));
  }
  return { reportId: reportId as string, reportNumber: number, token: raw };
}

/**
 * Removes report PDFs from storage, with the earlier versions kept beside a
 * report that was updated after a test master change (<report no>/v<time>/).
 */
export async function removeReportFiles(paths: string[]) {
  const bucket = db.storage.from("reports");
  const all = new Set(paths);
  // Only a report number's own folder; anything else in storage is left alone.
  const folders = new Set(paths.map((p) => p.split("/")[0]).filter((f) => /^NOVA-\d{4}-[A-Z0-9]+$/.test(f)));
  for (const folder of folders) {
    const { data } = await bucket.list(folder);
    for (const f of data ?? []) {
      if (f.id) all.add(`${folder}/${f.name}`);
      else if (/^v\d+$/.test(f.name)) for (const x of (await bucket.list(`${folder}/${f.name}`)).data ?? []) all.add(`${folder}/${f.name}/${x.name}`);
    }
  }
  return bucket.remove([...all]);
}

/**
 * Admin only: permanently deletes an order with its results, bill, payments
 * and released reports (database function lab_delete_visit), then removes
 * the report PDFs from storage.
 */
export async function deleteVisit(id: string) {
  const res = await db.rpc("lab_delete_visit", { p_visit: id });
  if (res.error) {
    console.error("[lab] delete order", res.error.message);
    if (/Could not find the function|schema cache/i.test(res.error.message ?? "")) {
      throw new LabError("Deleting orders isn't switched on yet. Ask for the admin delete migration (20261201100000) to be applied.");
    }
    if (res.error.code === "42501") throw new LabError("You don't have access to delete orders. Sign in again.");
    throw new LabError(res.error.message || "The order couldn't be deleted. Please try again.");
  }
  const paths = ((res.data as { file_paths?: string[] } | null)?.file_paths ?? []).filter(Boolean);
  if (paths.length) {
    const rm = await removeReportFiles(paths);
    if (rm.error) console.error("[lab] report PDFs not removed", paths, rm.error.message);
  }
}

/* ---------- Previous results (delta check) ---------- */

export type PreviousResult = { value_num: number | null; value_text: string | null; date: string; lab_no: string };

/**
 * The patient's most recent verified value for each parameter, from earlier
 * visits. Matches on the patient record, or on mobile and name when there is none.
 */
export async function loadPrevious(visit: LabVisit, parameterIds: string[]): Promise<Record<string, PreviousResult>> {
  if (!parameterIds.length) return {};
  let q = db.from("lab_visits").select("id, lab_no, created_at").neq("id", visit.id).neq("status", "cancelled").lt("created_at", visit.created_at).order("created_at", { ascending: false }).limit(20);
  if (visit.patient_id) q = q.eq("patient_id", visit.patient_id);
  else if (visit.mobile) q = q.eq("mobile", visit.mobile).ilike("patient_name", visit.patient_name);
  else return {};
  const visits = await q;
  if (visits.error || !visits.data?.length) return {};
  const byVisit = new Map((visits.data as Array<{ id: string; lab_no: string; created_at: string }>).map((v) => [v.id, v]));
  const res = await db
    .from("lab_results")
    .select("visit_id, parameter_id, value_num, value_text, verified_at")
    .in("visit_id", [...byVisit.keys()])
    .in("parameter_id", parameterIds)
    .eq("status", "verified");
  if (res.error) return {};
  const out: Record<string, PreviousResult> = {};
  for (const r of res.data as Array<{ visit_id: string; parameter_id: string; value_num: number | null; value_text: string | null; verified_at: string | null }>) {
    const v = byVisit.get(r.visit_id);
    if (!v) continue;
    const cur = out[r.parameter_id];
    if (!cur || v.created_at > cur.date) out[r.parameter_id] = { value_num: r.value_num, value_text: r.value_text, date: v.created_at, lab_no: v.lab_no };
  }
  return out;
}

/** A change of more than half the previous value (and not a tiny absolute change) needs a second look. */
export function bigChange(now: number | null, before: number | null): number | null {
  if (now == null || before == null || before === 0) return null;
  const pct = ((now - before) / Math.abs(before)) * 100;
  return Math.abs(pct) >= 50 ? Math.round(pct) : null;
}

/* ---------- Critical-value calls ---------- */

export type CriticalCall = {
  id: string;
  result_id: string;
  informed_name: string;
  informed_role: string;
  phone: string | null;
  method: string;
  read_back: boolean;
  note: string | null;
  called_at: string;
};

export async function loadCriticalCalls(visitId: string): Promise<CriticalCall[]> {
  const res = await db.from("lab_critical_calls").select("*").eq("visit_id", visitId).order("called_at");
  if (res.error) return [];
  return res.data as CriticalCall[];
}

export async function logCriticalCall(c: Omit<CriticalCall, "id" | "called_at"> & { visit_id: string }) {
  must(await db.from("lab_critical_calls").insert(c), "Couldn't save the call record.");
}
