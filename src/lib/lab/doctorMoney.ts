/**
 * Money owed to referring doctors, shared by the Doctors list and each
 * doctor's page: their referred orders, the cut on each (typed on the order,
 * or worked out per test: the doctor's own % for that test, else the test's
 * Referral %, else the doctor's usual %), payments made to them, and the
 * balance for any dates.
 */

import { lastDayOfMonth } from "@/lib/format";
import { explain, loadDoctorTestRates } from "@/lib/lab/api";
import { referralFee, type DoctorTestPct } from "@/lib/lab/referral";
import type { LabDoctor } from "@/lib/lab/types";
import { staffSupabase as db } from "@/lib/supabase/staffClient";

export type Invoice = { id: string; subtotal_inr: number; discount_inr: number; total_inr: number };
export type Order = {
  id: string;
  lab_no: string;
  visit_date: string;
  patient_name: string;
  doctor_id: string | null;
  doctor_name: string | null;
  referral_fee_inr?: number | null;
  lab_visit_tests: Array<{ test_id: string; test_name: string; price_inr: number; status: string }>;
  lab_invoices: Invoice | Invoice[] | null;
};
export type Payout = { id: string; doctor_id: string; amount_inr: number; paid_on: string; mode: string; reference: string | null; note: string | null };

export const MODES = [
  { value: "cash", label: "Cash" },
  { value: "upi", label: "UPI" },
  { value: "bank", label: "Bank transfer" },
  { value: "cheque", label: "Cheque" },
  { value: "other", label: "Other" },
];
export const modeLabel = (m: string) => MODES.find((x) => x.value === m)?.label ?? m;

export const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
export const invOf = (o: Order) => (Array.isArray(o.lab_invoices) ? o.lab_invoices[0] : o.lab_invoices) ?? null;
export const netOf = (o: Order) => Number(invOf(o)?.total_inr ?? 0);
export const grossOf = (o: Order) => Number(invOf(o)?.subtotal_inr ?? netOf(o));
export const conOf = (o: Order) => Number(invOf(o)?.discount_inr ?? 0);
export const testsOf = (o: Order) => o.lab_visit_tests.filter((t) => t.status !== "cancelled");

/** Words for a period: "December 2026" for a whole month, else the dates. */
export function periodWords(from: string, to: string) {
  const fullMonth = from.endsWith("-01") && to === lastDayOfMonth(from.slice(0, 7));
  const text = fullMonth ? new Date(`${from}T00:00:00Z`).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }) : from === to ? day(from) : `${day(from)} to ${day(to)}`;
  return {
    fullMonth,
    text,
    short: fullMonth ? text.split(" ")[0] : "these dates",
    inPeriod: fullMonth ? `in ${text}` : from === to ? "on this day" : "between these dates",
  };
}

type Res = { data: unknown; error: { message?: string; code?: string } | null };
/** The referral-fee update isn't applied: lab_visits.referral_fee_inr doesn't exist yet. */
const missingFeeColumn = (e: Res["error"]) => Boolean(e && /referral_fee_inr/.test(e.message ?? "") && (["42703", "PGRST204"].includes(e.code ?? "") || /does not exist|Could not find the/i.test(e.message ?? "")));
// Only the table itself missing: a missing column of it (42703) is a failed load.
const missingPayoutsTable = (e: Res["error"]) =>
  Boolean(e && e.code !== "42703" && /lab_doctor_payouts/.test(e.message ?? "") && (["42P01", "PGRST205"].includes(e.code ?? "") || /relation "?(public\.)?lab_doctor_payouts"? does not exist|Could not find the table '?(public\.)?lab_doctor_payouts/i.test(e.message ?? "")));

/** Every row, not just the first 1,000 (the API's cap per request): each page starts after the last id read. */
async function allPages<T extends { id: string }>(page: (after: string | null) => PromiseLike<Res>): Promise<{ data: T[] | null; error: Res["error"] }> {
  const out: T[] = [];
  for (let after: string | null = null; ; ) {
    const { data, error } = await page(after);
    if (error) return { data: null, error };
    const rows = (data ?? []) as T[];
    out.push(...rows);
    if (rows.length < 1000) return { data: out, error: null };
    after = rows[rows.length - 1].id;
  }
}

export type DoctorMoney = {
  doctors: LabDoctor[];
  /** Referred orders, all dates, oldest first. */
  orders: Order[];
  /** Payments to doctors, all dates, newest first. */
  payouts: Payout[];
  testPct: Map<string, number | null>;
  testNames: Map<string, string>;
  /** Each doctor's own cut on particular tests: doctor id → (test id → %). */
  ownCuts: Map<string, DoctorTestPct>;
  /** The doctors' own test cuts couldn't be loaded: cuts may be wrong, so payments and statements wait. */
  ratesError: boolean;
  /** The referral-fee update isn't applied: cuts can't be typed per order and payments can't be kept. */
  setupNeeded: boolean;
};

/**
 * Everything needed to work out what doctors are owed: every referred order
 * and payment (all dates and every page, so balances carried from earlier
 * are complete). With doctorId, only that doctor's.
 */
export async function loadDoctorMoney(doctorId?: string): Promise<{ data: DoctorMoney; error: null } | { data: null; error: string }> {
  const cols = "id, lab_no, visit_date, patient_name, doctor_id, doctor_name, lab_visit_tests(test_id, test_name, price_inr, status), lab_invoices(id, subtotal_inr, discount_inr, total_inr)";
  const visits = (sel: string) =>
    allPages<Order>((after) => {
      let q = db.from("lab_visits").select(sel).neq("status", "cancelled").order("id").limit(1000);
      q = doctorId ? q.eq("doctor_id", doctorId) : q.not("doctor_id", "is", null);
      if (after) q = q.gt("id", after);
      return q;
    });
  const doctorsQ = allPages<LabDoctor>((after) => {
    let q = db.from("lab_doctors").select("*").order("id").limit(1000);
    if (doctorId) q = q.eq("id", doctorId);
    return after ? q.gt("id", after) : q;
  });
  const [d, withFee, p, t, own] = await Promise.all([
    doctorsQ,
    visits(`${cols}, referral_fee_inr`),
    allPages<Payout>((after) => {
      let q = db.from("lab_doctor_payouts").select("id, doctor_id, amount_inr, paid_on, mode, reference, note").order("id").limit(1000);
      if (doctorId) q = q.eq("doctor_id", doctorId);
      if (after) q = q.gt("id", after);
      return q;
    }),
    allPages<{ id: string; name: string; referral_pct: number | null }>((after) => {
      const q = db.from("lab_tests").select("id, name, referral_pct").order("id").limit(1000);
      return after ? q.gt("id", after) : q;
    }),
    loadDoctorTestRates(doctorId),
  ]);
  // Before the referral-fee migration: cuts come from the doctor's % and payments can't be kept yet.
  const o = missingFeeColumn(withFee.error) ? await visits(cols) : withFee;
  const failed = d.error ?? o.error ?? t.error ?? (p.error && !missingPayoutsTable(p.error) ? p.error : null);
  if (failed) return { data: null, error: explain(failed, "Couldn't load the doctors' orders and payments.") };
  const testRows = (t.data ?? []) as Array<{ id: string; name: string; referral_pct: number | null }>;
  return {
    error: null,
    data: {
      doctors: (d.data ?? []) as LabDoctor[],
      orders: [...(o.data ?? [])].sort((a, b) => a.visit_date.localeCompare(b.visit_date) || a.lab_no.localeCompare(b.lab_no)),
      payouts: p.error ? [] : [...(p.data ?? [])].sort((a, b) => b.paid_on.localeCompare(a.paid_on)),
      testPct: new Map(testRows.map((x) => [x.id, x.referral_pct != null ? Number(x.referral_pct) : null])),
      testNames: new Map(testRows.map((x) => [x.id, x.name])),
      ownCuts: own.rates,
      ratesError: own.status === "error",
      setupNeeded: missingFeeColumn(withFee.error) || missingPayoutsTable(p.error),
    },
  };
}

/** What patients have paid on these bills, 200 bills a request (keeps each request's address short). */
export async function loadPaidOnBills(invoiceIds: string[]): Promise<{ paid: Record<string, number>; error: string | null }> {
  const paid: Record<string, number> = {};
  for (let i = 0; i < invoiceIds.length; i += 200) {
    const r = await db.from("lab_invoice_balances").select("invoice_id, paid_inr").in("invoice_id", invoiceIds.slice(i, i + 200));
    if (r.error) return { paid: {}, error: explain(r.error, "Couldn't load what patients have paid.") };
    for (const x of (r.data ?? []) as Array<{ invoice_id: string; paid_inr: number }>) if (x.paid_inr != null) paid[x.invoice_id] = Number(x.paid_inr);
  }
  if (invoiceIds.some((id) => !Number.isFinite(paid[id]))) {
    return { paid: {}, error: "Some patient payments are unavailable. Reload before exporting a statement." };
  }
  return { paid, error: null };
}

/** The doctor's cut on one order: typed on the order, else worked out per test. */
export function cutOf(o: Order, m: Pick<DoctorMoney, "doctors" | "testPct" | "ownCuts">) {
  if (o.referral_fee_inr != null) return { fee: Number(o.referral_fee_inr), auto: false };
  const pct = m.doctors.find((d) => d.id === o.doctor_id)?.referral_pct;
  return { fee: referralFee(testsOf(o), m.testPct, pct != null ? Number(pct) : null, grossOf(o), netOf(o), m.ownCuts.get(o.doctor_id ?? "")), auto: true };
}

export type DoctorPeriod = {
  orders: Order[];
  billed: number;
  /** Cut on the orders in the period. */
  earned: number;
  /** Owed from before the period: cuts less payments. */
  carried: number;
  paid: number;
  payments: Payout[];
  /** Balance at the end of the period. */
  due: number;
  /** Owed now, every date. */
  owedNow: number;
};

/** One doctor's figures for From to To (both included). */
export function doctorPeriod(doctorId: string, m: DoctorMoney, from: string, to: string): DoctorPeriod {
  const all = m.orders.filter((o) => o.doctor_id === doctorId);
  const allPaid = m.payouts.filter((p) => p.doctor_id === doctorId);
  const cut = (o: Order) => cutOf(o, m).fee;
  const sum = <T,>(list: T[], f: (x: T) => number) => list.reduce((n, x) => n + f(x), 0);
  const orders = all.filter((o) => o.visit_date >= from && o.visit_date <= to);
  const payments = allPaid.filter((p) => p.paid_on >= from && p.paid_on <= to);
  const carried = sum(all.filter((o) => o.visit_date < from), cut) - sum(allPaid.filter((p) => p.paid_on < from), (p) => Number(p.amount_inr));
  const earned = sum(orders, cut);
  const paid = sum(payments, (p) => Number(p.amount_inr));
  return {
    orders,
    billed: sum(orders, netOf),
    earned,
    carried,
    paid,
    payments,
    due: carried + earned - paid,
    owedNow: sum(all, cut) - sum(allPaid, (p) => Number(p.amount_inr)),
  };
}
