"use client";

/**
 * Doctor statements (admins and doctors): one page per month (or any dates
 * picked with From and To) for referring
 * doctors, laid out like the lab's EzyReports statement: for every order the
 * lab no., date, patient, tests, total charges (TC), concession (CON), amount
 * paid (ADV), balance (BAL) and the doctor's cut (PRO). Then payments made to
 * the doctor, anything carried from earlier months and the balance due.
 * The cut is the amount saved on the order, or worked out per test (the
 * doctor's own % for that test, else the test's Referral %, else the
 * doctor's usual %). Those rates are set in Referring doctors, not here;
 * this page is where all the money is: orders, cuts, payments, what's owed
 * now (all months) and the statement PDF. Staff can change the cut on a
 * single order (when it was agreed differently) and record payments;
 * doctors can view.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Download, FileText, HandCoins, Printer, Trash2 } from "lucide-react";
import { Alert, Badge, Button, Card, EmptyState, Field, Input, Select, Skeleton, Table, TBody, TD, TH, THead, TR, useFeedback } from "@/components/ds";
import { useStaff } from "@/components/admin/AdminLayoutShell";
import { explain, loadDoctorTestRates } from "@/lib/lab/api";
import { rupees } from "@/lib/lab/logic";
import { missingRate, referralFee, type DoctorTestPct } from "@/lib/lab/referral";
import { buildDoctorStatementPdf } from "@/lib/lab/doctorStatementPdf";
import { staffSupabase as db } from "@/lib/supabase/staffClient";
import { todayIST } from "@/lib/staff";

type Doctor = { id: string; name: string; qualification: string | null; clinic: string | null; referral_pct: number | null; is_active: boolean };
type Order = {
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
type Invoice = { id: string; subtotal_inr: number; discount_inr: number; total_inr: number };
type Payout = { id: string; doctor_id: string; amount_inr: number; paid_on: string; mode: string; reference: string | null; note: string | null };

const MODES = [
  { value: "cash", label: "Cash" },
  { value: "upi", label: "UPI" },
  { value: "bank", label: "Bank transfer" },
  { value: "cheque", label: "Cheque" },
  { value: "other", label: "Other" },
];

const monthEnd = (m: string) => {
  const [y, mo] = m.split("-").map(Number);
  return `${m}-${String(new Date(Date.UTC(y, mo, 0)).getUTCDate()).padStart(2, "0")}`;
};
const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const invOf = (o: Order) => (Array.isArray(o.lab_invoices) ? o.lab_invoices[0] : o.lab_invoices) ?? null;
const netOf = (o: Order) => Number(invOf(o)?.total_inr ?? 0);
const grossOf = (o: Order) => Number(invOf(o)?.subtotal_inr ?? netOf(o));
const conOf = (o: Order) => Number(invOf(o)?.discount_inr ?? 0);
const testsOf = (o: Order) => o.lab_visit_tests.filter((t) => t.status !== "cancelled");

type Res = { data: unknown; error: { message?: string; code?: string } | null };
/** The referral-fee update isn't applied: lab_visits.referral_fee_inr or lab_doctor_payouts doesn't exist yet. Any other error is a failed load. */
const missingFeeColumn = (e: Res["error"]) => Boolean(e && /referral_fee_inr/.test(e.message ?? "") && (["42703", "PGRST204"].includes(e.code ?? "") || /does not exist|Could not find the/i.test(e.message ?? "")));
// Only the table itself missing: a missing column of it (42703, e.g. lab_doctor_payouts.note) is a failed load.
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

export default function DoctorStatementsPage() {
  // Every role changes per-order cuts and records payments to doctors.
  const { canEdit } = useStaff();
  const { toast, confirm } = useFeedback();
  // The statement covers From to To (both included). Picking a month sets the whole month.
  const [range, setRange] = useState(() => {
    const m = todayIST().slice(0, 7);
    return { from: `${m}-01`, to: monthEnd(m) };
  });
  const { from, to } = range;
  const fullMonth = from.endsWith("-01") && to === monthEnd(from.slice(0, 7));
  const month = fullMonth ? from.slice(0, 7) : "";
  // Tags what was loaded, so figures from other dates are never shown as these.
  const period = `${from}..${to}`;
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [payouts, setPayouts] = useState<Payout[]>([]);
  const [setupNeeded, setSetupNeeded] = useState(false);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [paying, setPaying] = useState<string | null>(null);
  const [testPct, setTestPct] = useState<Map<string, number | null>>(new Map());
  // Each doctor's own cut on particular tests (set in Referring doctors): doctor id → (test id → %).
  const [ownCuts, setOwnCuts] = useState<Map<string, DoctorTestPct>>(new Map());
  // The doctors' own test cuts couldn't be loaded: cuts below may be wrong, so payments and PDFs wait.
  const [ratesError, setRatesError] = useState(false);
  // What patients have paid on each bill, for the dates it was loaded for (ADV and BAL use it only for those dates).
  const [paidByInvoice, setPaidByInvoice] = useState<{ period: string; paid: Record<string, number> } | null>(null);
  // Only the latest load may set state: switching dates quickly can't leave earlier dates' answer on screen.
  const loadSeq = useRef(0);
  // A load is running (also a reload of the same dates): CSV, Print, PDFs and payments wait for it.
  const [loading, setLoading] = useState(true);
  const [testNames, setTestNames] = useState<Map<string, string>>(new Map());

  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    const stale = () => seq !== loadSeq.current;
    setLoading(true);
    setError("");
    const cols = "id, lab_no, visit_date, patient_name, doctor_id, doctor_name, lab_visit_tests(test_id, test_name, price_inr, status), lab_invoices(id, subtotal_inr, discount_inr, total_inr)";
    // Every referred order and every payment, all months and every page, so "owed now" and carried balances are complete.
    const visits = (sel: string) =>
      allPages<Order>((after) => {
        let q = db.from("lab_visits").select(sel).not("doctor_id", "is", null).neq("status", "cancelled").order("id").limit(1000);
        if (after) q = q.gt("id", after);
        return q;
      });
    const [d, withFee, p] = await Promise.all([
      db.from("lab_doctors").select("id, name, qualification, clinic, referral_pct, is_active").order("name"),
      visits(`${cols}, referral_fee_inr`),
      allPages<Payout>((after) => {
        let q = db.from("lab_doctor_payouts").select("id, doctor_id, amount_inr, paid_on, mode, reference, note").order("id").limit(1000);
        if (after) q = q.gt("id", after);
        return q;
      }),
    ]);
    if (stale()) return;
    // Before the referral-fee migration: fees come from each doctor's % and payments can't be kept yet.
    const o = missingFeeColumn(withFee.error) ? await visits(cols) : withFee;
    if (stale()) return;
    setSetupNeeded(missingFeeColumn(withFee.error) || missingPayoutsTable(p.error));
    // Any other failure would show wrong balances, so nothing is shown or exported: these dates never become ready.
    const fail = (e: Res["error"]) => {
      setError(explain(e, "Couldn't load doctor payouts."));
      setOrders([]);
      setPayouts([]);
      setPaidByInvoice(null);
      setLoading(false);
    };
    const failed = d.error ?? o.error ?? (p.error && !missingPayoutsTable(p.error) ? p.error : null);
    if (failed) return fail(failed);
    const list = [...(o.data ?? [])].sort((a, b) => a.visit_date.localeCompare(b.visit_date) || a.lab_no.localeCompare(b.lab_no));
    // Each test's own Referral %, and what the patient has paid on each bill in these dates.
    const invoiceIds = list.filter((x) => x.visit_date >= from && x.visit_date <= to).map((x) => invOf(x)?.id).filter(Boolean) as string[];
    // Bill balances for every order in these dates, 200 bills a request (keeps each request's address short).
    const balances = async () => {
      const rows: Array<{ invoice_id: string; paid_inr: number }> = [];
      for (let i = 0; i < invoiceIds.length; i += 200) {
        const r = await db.from("lab_invoice_balances").select("invoice_id, paid_inr").in("invoice_id", invoiceIds.slice(i, i + 200));
        if (r.error) return { data: null, error: r.error };
        rows.push(...((r.data ?? []) as typeof rows));
      }
      return { data: rows, error: null };
    };
    const [t, bal, own] = await Promise.all([db.from("lab_tests").select("id, name, referral_pct"), balances(), loadDoctorTestRates()]);
    if (stale()) return;
    if (t.error || bal.error) return fail(t.error ?? bal.error);
    setOwnCuts(own.rates);
    setRatesError(own.status === "error");
    const testRows = (t.data ?? []) as Array<{ id: string; name: string; referral_pct: number | null }>;
    setTestPct(new Map(testRows.map((x) => [x.id, x.referral_pct != null ? Number(x.referral_pct) : null])));
    setTestNames(new Map(testRows.map((x) => [x.id, x.name])));
    setPaidByInvoice({ period: `${from}..${to}`, paid: Object.fromEntries((bal.data ?? []).map((x) => [x.invoice_id, Number(x.paid_inr)])) });
    setLoading(false);
    setDoctors((d.data ?? []) as Doctor[]);
    setOrders(list);
    setPayouts(p.error ? [] : [...(p.data ?? [])].sort((a, b) => b.paid_on.localeCompare(a.paid_on)));
  }, [from, to]);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  // A payment saved after the dates were changed refreshes the dates now shown, not the ones it started in.
  const latestLoad = useRef(load);
  useEffect(() => {
    latestLoad.current = load;
  }, [load]);

  // /admin/lab/referrals/?doctor=<id> opens that doctor's details.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("doctor");
    if (id) void Promise.resolve().then(() => setOpen(id));
  }, []);

  const feeOf = useCallback(
    (o: Order) => {
      if (o.referral_fee_inr != null) return { fee: Number(o.referral_fee_inr), auto: false };
      const pct = doctors.find((d) => d.id === o.doctor_id)?.referral_pct;
      return { fee: referralFee(testsOf(o), testPct, pct != null ? Number(pct) : null, grossOf(o), netOf(o), ownCuts.get(o.doctor_id ?? "")), auto: true };
    },
    [doctors, testPct, ownCuts],
  );

  // The dates run to today or later: their balance due is what's owed now.
  const isNow = to >= todayIST();
  const rows = useMemo(() => {
    if (!orders) return [];
    return doctors
      .map((d) => {
        const all = orders.filter((o) => o.doctor_id === d.id);
        const allPaid = payouts.filter((p) => p.doctor_id === d.id);
        // Owed now: every cut so far less every payment so far, whatever month is shown.
        const owedNow = all.reduce((n, o) => n + feeOf(o).fee, 0) - allPaid.reduce((n, p) => n + Number(p.amount_inr), 0);
        const mine = all.filter((o) => o.visit_date <= to);
        const inMonth = mine.filter((o) => o.visit_date >= from);
        const before = mine.filter((o) => o.visit_date < from);
        const paidAll = allPaid.filter((p) => p.paid_on <= to);
        const earned = inMonth.reduce((n, o) => n + feeOf(o).fee, 0);
        const earnedBefore = before.reduce((n, o) => n + feeOf(o).fee, 0);
        const paidMonth = paidAll.filter((p) => p.paid_on >= from).reduce((n, p) => n + Number(p.amount_inr), 0);
        const paidBefore = paidAll.filter((p) => p.paid_on < from).reduce((n, p) => n + Number(p.amount_inr), 0);
        const carried = earnedBefore - paidBefore;
        const billed = inMonth.reduce((n, o) => n + netOf(o), 0);
        return { doctor: d, orders: inMonth, billed, earned, paidMonth, carried, due: carried + earned - paidMonth, payments: paidAll, owedNow };
      })
      .filter((r) => r.orders.length || r.carried || r.paidMonth || r.payments.some((p) => p.paid_on >= from))
      .sort((a, b) => b.due - a.due);
  }, [orders, payouts, doctors, feeOf, from, to]);

  const totals = rows.reduce((t, r) => ({ billed: t.billed + r.billed, earned: t.earned + r.earned, paid: t.paid + r.paidMonth, due: t.due + r.due }), { billed: 0, earned: 0, paid: 0, due: 0 });
  // Owed to all doctors now (every month), counted over every doctor, not just those shown for this month.
  const owedNow = useMemo(() => {
    let owed = 0;
    let ahead = 0;
    for (const d of doctors) {
      const n = (orders ?? []).filter((o) => o.doctor_id === d.id).reduce((sum, o) => sum + feeOf(o).fee, 0) - payouts.filter((p) => p.doctor_id === d.id).reduce((sum, p) => sum + Number(p.amount_inr), 0);
      if (n > 0) owed += n;
      else ahead -= n;
    }
    return { owed, ahead };
  }, [doctors, orders, payouts, feeOf]);
  const noRate = rows.filter((r) => r.orders.some((o) => o.referral_fee_inr == null && missingRate(testsOf(o), testPct, r.doctor.referral_pct != null ? Number(r.doctor.referral_pct) : null, ownCuts.get(r.doctor.id))));
  // The dates on screen have finished loading, bill balances included.
  const ready = orders != null && paidByInvoice?.period === period;
  // Figures can be exported or acted on: loaded in full and not being reloaded.
  const live = ready && !loading;
  const paidOf = (o: Order) => (paidByInvoice?.period === period ? paidByInvoice.paid[invOf(o)?.id ?? ""] : undefined) ?? 0;
  // "December 2026" for a whole month, else "5 Dec 2026 to 13 Dec 2026".
  const periodText = fullMonth ? new Date(`${from}T00:00:00Z`).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }) : from === to ? day(from) : `${day(from)} to ${day(to)}`;
  const periodShort = fullMonth ? periodText.split(" ")[0] : "these dates";
  const inPeriod = fullMonth ? "this month" : from === to ? "on this day" : "between these dates";
  const pickMonth = (m: string) => {
    const mm = m || todayIST().slice(0, 7);
    setRange({ from: `${mm}-01`, to: monthEnd(mm) });
    openDoctor(null);
    setPaying(null);
  };
  const pickFrom = (d: string) => {
    if (!d) return;
    setRange((r) => ({ from: d, to: d > r.to ? d : r.to }));
    openDoctor(null);
    setPaying(null);
  };
  const pickTo = (d: string) => {
    if (!d) return;
    setRange((r) => ({ from: d < r.from ? d : r.from, to: d }));
    openDoctor(null);
    setPaying(null);
  };

  const download = () => {
    const lines = [
      ["Doctor", "Orders", "Billed (INR)", "Fee (INR)", "From earlier (INR)", "Paid (INR)", "Balance due (INR)", "Owed now, all months (INR)"],
      ...rows.map((r) => [r.doctor.name, r.orders.length, r.billed, r.earned, r.carried, r.paidMonth, r.due, r.owedNow]),
      [],
      ["Doctor", "Lab no.", "Date", "Patient", "Tests", "TC (INR)", "CON (INR)", "ADV (INR)", "BAL (INR)", "PRO (INR)"],
      ...rows.flatMap((r) => r.orders.map((o) => [r.doctor.name, o.lab_no, o.visit_date, o.patient_name, testsOf(o).map((t) => t.test_name).join("; "), grossOf(o), conOf(o), paidOf(o), Math.max(0, netOf(o) - paidOf(o)), feeOf(o).fee])),
    ];
    const text = lines.map((l) => l.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `nova-doctor-statements-${fullMonth ? month : `${from}-to-${to}`}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const setFee = async (o: Order, value: string) => {
    const v = value.trim() === "" ? null : Math.max(0, Number(value) || 0);
    const res = await db.from("lab_visits").update({ referral_fee_inr: v }).eq("id", o.id);
    if (res.error) return toast({ tone: "danger", title: "Couldn't change the fee", description: explain(res.error, "Please try again.") });
    setOrders((list) => (list ?? []).map((x) => (x.id === o.id ? { ...x, referral_fee_inr: v } : x)));
  };

  const openDoctor = (id: string | null) => setOpen(id);

  const statementPdf = async (r: (typeof rows)[number], letterhead: boolean) => {
    const win = window.open("", "_blank");
    try {
      const pct = r.doctor.referral_pct != null ? Number(r.doctor.referral_pct) : null;
      const mine = ownCuts.get(r.doctor.id);
      const own = [
        ...new Set(
          r.orders.flatMap((o) =>
            testsOf(o)
              .map((t) => ({ t, pct: mine?.get(t.test_id) ?? testPct.get(t.test_id) }))
              .filter((x) => x.pct != null)
              .map((x) => `${testNames.get(x.t.test_id) ?? x.t.test_name} at ${x.pct}%`),
          ),
        ),
      ];
      const basis = `Cut: ${pct != null ? `${pct}% of each test` : "only tests with their own %"} after concession${own.length ? `; ${own.join(", ")}` : ""}${r.orders.some((o) => o.referral_fee_inr != null) ? "; some cuts agreed per order" : ""}.`;
      const bytes = await buildDoctorStatementPdf({
        doctor: r.doctor,
        from,
        to,
        rows: r.orders.map((o) => ({ lab_no: o.lab_no, date: o.visit_date, patient: o.patient_name, tests: testsOf(o).map((t) => t.test_name).join(", "), tc: grossOf(o), con: conOf(o), adv: paidOf(o), bal: Math.max(0, netOf(o) - paidOf(o)), pro: feeOf(o).fee })),
        carried: r.carried,
        payments: r.payments.filter((p) => p.paid_on >= from).map((p) => ({ date: p.paid_on, mode: MODES.find((m) => m.value === p.mode)?.label ?? p.mode, reference: p.reference, amount: Number(p.amount_inr) })),
        basis,
        letterhead,
      });
      const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
      if (win) win.location.href = url;
      else window.open(url, "_blank");
    } catch (e) {
      win?.close();
      toast({ tone: "danger", title: "Couldn't make the statement", description: e instanceof Error ? e.message : undefined });
    }
  };

  const removePayment = async (p: Payout, name: string) => {
    const ok = await confirm({ title: `Remove this ${rupees(Number(p.amount_inr))} payment?`, description: `Paid to ${name} on ${day(p.paid_on)}. Only remove it if it was entered by mistake.`, confirmLabel: "Remove payment", tone: "danger" });
    if (!ok) return;
    const res = await db.from("lab_doctor_payouts").delete().eq("id", p.id);
    if (res.error) return toast({ tone: "danger", title: "Couldn't remove", description: explain(res.error, "Please try again.") });
    setPayouts((list) => list.filter((x) => x.id !== p.id));
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-fg">Doctor statements</h1>
          <p className="mt-1 text-sm text-fg-subtle">Orders each doctor referred {fullMonth ? `in ${periodText}` : from === to ? `on ${periodText}` : `from ${day(from)} to ${day(to)}`}, with total charges, concession, paid, balance and the doctor&apos;s cut, then payments and the balance due. Cuts are worked out per test, so there&apos;s nothing to calculate.</p>
        </div>
        <div className="flex flex-wrap items-end gap-3 print:hidden">
          <label className="flex flex-col gap-1 text-xs font-medium text-fg-subtle">
            Month
            <Input type="month" value={month} max={todayIST().slice(0, 7)} onChange={(e) => pickMonth(e.target.value)} className="w-44" />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-fg-subtle">
            From
            <Input type="date" value={from} max={todayIST()} onChange={(e) => pickFrom(e.target.value)} className="w-40" />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-fg-subtle">
            To
            <Input type="date" value={to} min={from} onChange={(e) => pickTo(e.target.value)} className="w-40" />
          </label>
          <div className="flex-1" />
          <Button variant="secondary" icon={<Download />} onClick={download} disabled={!live || ratesError || !rows.length}>
            CSV
          </Button>
          <Button variant="secondary" icon={<Printer />} onClick={() => window.print()} disabled={!live || ratesError || !rows.length}>
            Print
          </Button>
        </div>
      </div>

      {error ? <Alert tone="danger">{error}</Alert> : null}
      {ratesError ? (
        <Alert tone="danger" title="Doctors' test cuts didn't load">
          Cuts on this page may be wrong, so payments, statement PDFs, CSV and Print are paused. Reload the page to try again.
        </Alert>
      ) : null}
      {setupNeeded ? (
        <Alert tone="warning" title="One database update needed">
          Fees below are worked out from each doctor&apos;s %, but payments can&apos;t be recorded and fees can&apos;t be changed per order until the referral-fee update is applied.
        </Alert>
      ) : null}
      {noRate.length ? (
        <Alert tone="info">
          No referral % set for{" "}
          {noRate.map((r, i) => (
            <span key={r.doctor.id}>
              {i ? ", " : ""}
              <Link href={`/admin/lab/doctors/?doctor=${r.doctor.id}`} className="font-medium text-accent hover:underline">
                {r.doctor.name}
              </Link>
            </span>
          ))}
          , so some cuts show as ₹0. Click a name to set their % in Referring doctors{canEdit ? ", or type the cut on each order below" : ""}.
        </Alert>
      ) : null}

      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: `Billed for referred orders`, value: totals.billed },
          { label: `Doctors' fees for ${periodShort}`, value: totals.earned },
          { label: `Paid to doctors ${inPeriod}`, value: totals.paid },
          isNow
            ? { label: "Owed to doctors now", value: owedNow.owed, strong: true, note: owedNow.ahead ? `Not counting ${rupees(owedNow.ahead)} paid ahead` : "" }
            : { label: fullMonth ? `Balance due at end of ${periodShort}` : `Balance due on ${day(to)}`, value: totals.due, strong: true, note: `${rupees(owedNow.owed)} owed to doctors now (all months)` },
        ].map((t) => (
          <Card key={t.label} className="py-4">
            <dt className="text-xs text-fg-subtle">{t.label}</dt>
            <dd className={`mt-1 text-2xl font-semibold tabular ${"strong" in t && t.strong && t.value > 0 ? "text-danger" : "text-fg"}`}>{ready ? rupees(t.value) : "…"}</dd>
            {ready && "note" in t && t.note ? <dd className="mt-0.5 text-xs text-fg-subtle">{t.note}</dd> : null}
          </Card>
        ))}
      </dl>

      <Card padded={false} className="overflow-hidden">
        {!ready ? (
          error ? (
            <p className="px-5 py-6 text-sm text-fg-subtle">Nothing is shown until the statement loads in full. Reload the page to try again.</p>
          ) : (
            <div className="p-6">
              <Skeleton className="h-40 w-full" />
            </div>
          )
        ) : rows.length === 0 ? (
          <EmptyState icon={<HandCoins />} title={`No referred orders ${inPeriod}`} description="When an order has a referring doctor, it appears here with the doctor's fee." />
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>Doctor</TH>
                <TH className="text-right">Orders</TH>
                <TH className="text-right">Billed</TH>
                <TH className="text-right">Fee</TH>
                <TH className="text-right">From earlier</TH>
                <TH className="text-right">Paid</TH>
                <TH className="text-right">Balance due</TH>
                <TH className="text-right print:hidden">Actions</TH>
              </tr>
            </THead>
            <TBody>
              {rows.map((r) => (
                <TR key={r.doctor.id} selected={open === r.doctor.id}>
                  <TD>
                    <button type="button" onClick={() => openDoctor(open === r.doctor.id ? null : r.doctor.id)} className="text-left font-medium text-fg hover:text-accent">
                      {r.doctor.name}
                    </button>
                    {r.doctor.referral_pct != null ? (
                      <span className="block text-xs text-fg-subtle">{Number(r.doctor.referral_pct)}% unless a test has a different %</span>
                    ) : (
                      <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                        <Badge tone="warning">No usual %</Badge>
                        <Link href={`/admin/lab/doctors/?doctor=${r.doctor.id}`} className="font-medium text-accent hover:underline print:hidden">
                          Set it in Referring doctors
                        </Link>
                      </span>
                    )}
                  </TD>
                  <TD className="text-right tabular">{r.orders.length}</TD>
                  <TD className="text-right tabular">{rupees(r.billed)}</TD>
                  <TD className="text-right tabular">{rupees(r.earned)}</TD>
                  <TD className="text-right tabular text-fg-muted">{r.carried ? rupees(r.carried) : "-"}</TD>
                  <TD className="text-right tabular">{r.paidMonth ? rupees(r.paidMonth) : "-"}</TD>
                  <TD className={`text-right tabular font-semibold ${r.due > 0 ? "text-danger" : r.due < 0 ? "text-success" : "text-fg"}`}>
                    {r.due < 0 ? `${rupees(-r.due)} paid ahead` : rupees(r.due)}
                    {!isNow && r.owedNow !== r.due ? <span className="block text-xs font-normal text-fg-subtle">{r.owedNow < 0 ? `${rupees(-r.owedNow)} paid ahead now` : `${rupees(r.owedNow)} owed now`}</span> : null}
                  </TD>
                  <TD className="text-right print:hidden">
                    <div className="flex justify-end gap-2">
                      <Button size="sm" variant="secondary" onClick={() => openDoctor(open === r.doctor.id ? null : r.doctor.id)}>
                        {open === r.doctor.id ? "Hide" : "Details"}
                      </Button>
                      {canEdit ? (
                        <Button size="sm" icon={<HandCoins />} disabled={!live || setupNeeded || ratesError} onClick={() => { openDoctor(r.doctor.id); setPaying(r.doctor.id); }}>
                          Record payment
                        </Button>
                      ) : null}
                    </div>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>

      {open
        ? (() => {
            const r = rows.find((x) => x.doctor.id === open);
            if (!r || !ready) return null;
            const pct = r.doctor.referral_pct != null ? Number(r.doctor.referral_pct) : null;
            // What the cut is made of, without sums that could round differently from the total.
            const base = new Map<string, number>();
            let typedCount = 0;
            let typedSum = 0;
            for (const o of r.orders) {
              if (o.referral_fee_inr != null) {
                typedCount += 1;
                typedSum += Number(o.referral_fee_inr);
                continue;
              }
              const factor = grossOf(o) > 0 ? Math.min(1, Math.max(0, netOf(o) / grossOf(o))) : 1;
              const mine = ownCuts.get(r.doctor.id);
              for (const t of testsOf(o)) {
                const forDoctor = mine?.get(t.test_id);
                const own = testPct.get(t.test_id);
                const name = testNames.get(t.test_id) ?? t.test_name;
                const key = forDoctor != null ? `${name} at ${forDoctor}% for this doctor` : own != null ? `${name} at its own ${own}%` : pct != null ? `${pct}%` : "No % (not counted)";
                base.set(key, (base.get(key) ?? 0) + Number(t.price_inr) * factor);
              }
            }
            const parts = [...base.entries()].sort((a, b) => (a[0].startsWith(`${pct}%`) ? -1 : b[0].startsWith(`${pct}%`) ? 1 : b[1] - a[1]));
            return (
              <div className="grid gap-6">
                <Card padded={false} className="overflow-hidden">
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-3">
                    <div className="min-w-0">
                      <h2 className="font-semibold text-fg">{r.doctor.name} · orders in {periodText}</h2>
                      <p className="text-xs text-fg-subtle">TC total charges · CON concession · ADV paid · BAL balance · PRO doctor&apos;s cut.{canEdit ? " Change a cut if this order was agreed differently; clear it to go back to the worked-out amount." : ""}</p>
                      {parts.length || typedCount ? (
                        <p className="mt-1 text-xs text-fg-subtle print:hidden">
                          Cut: {parts.map(([k, v]) => `${k} on ${rupees(Math.round(v))}`).join(" · ")}
                          {typedCount ? `${parts.length ? " · " : ""}${typedCount} order${typedCount === 1 ? "" : "s"} with a cut typed by hand (${rupees(typedSum)})` : ""}
                          {parts.length ? ". Amounts are after concession" : ""}. The doctor&apos;s % and test cuts are set in{" "}
                          <Link href="/admin/lab/doctors" className="font-medium text-accent hover:underline">
                            Referring doctors
                          </Link>
                          .
                        </p>
                      ) : null}
                    </div>
                    <span className="flex flex-wrap gap-2 print:hidden">
                      <Button size="sm" variant="secondary" icon={<Printer />} disabled={!live || ratesError} onClick={() => void statementPdf(r, true)}>
                        Statement PDF
                      </Button>
                      <Button size="sm" variant="ghost" icon={<FileText />} disabled={!live || ratesError} onClick={() => void statementPdf(r, false)}>
                        Without letterhead
                      </Button>
                    </span>
                  </div>
                  {r.orders.length ? (
                    <div className="overflow-x-auto">
                    <Table>
                      <THead>
                        <tr>
                          <TH>Lab no.</TH>
                          <TH>Date</TH>
                          <TH>Patient</TH>
                          <TH>Tests</TH>
                          <TH className="text-right" title="Total charges">TC</TH>
                          <TH className="text-right" title="Concession">CON</TH>
                          <TH className="text-right" title="Paid">ADV</TH>
                          <TH className="text-right" title="Balance">BAL</TH>
                          <TH className="text-right" title="Doctor's cut">PRO</TH>
                        </tr>
                      </THead>
                      <TBody>
                        {r.orders.map((o) => {
                          const f = feeOf(o);
                          const bal = Math.max(0, netOf(o) - paidOf(o));
                          return (
                            <TR key={o.id}>
                              <TD>
                                <Link href={`/admin/lab/visit/?id=${o.id}`} className="font-mono text-sm font-semibold text-fg hover:text-accent">
                                  {o.lab_no}
                                </Link>
                              </TD>
                              <TD className="whitespace-nowrap text-sm">{day(o.visit_date)}</TD>
                              <TD className="text-sm">{o.patient_name}</TD>
                              <TD className="max-w-[16rem] text-xs text-fg-muted">{testsOf(o).map((t) => t.test_name).join(", ")}</TD>
                              <TD className="text-right tabular text-sm">{rupees(grossOf(o))}</TD>
                              <TD className="text-right tabular text-sm text-fg-muted">{conOf(o) ? rupees(conOf(o)) : "0"}</TD>
                              <TD className="text-right tabular text-sm text-fg-muted">{rupees(paidOf(o))}</TD>
                              <TD className={`text-right tabular text-sm ${bal > 0 ? "font-semibold text-danger" : "text-fg-muted"}`}>{rupees(bal)}</TD>
                              <TD className="text-right">
                                {canEdit ? (
                                  <span className="inline-flex items-center gap-2">
                                    {f.auto ? <Badge>auto</Badge> : null}
                                    <input
                                      key={`${o.id}-${o.referral_fee_inr ?? "auto"}`}
                                      aria-label={`Doctor's cut for ${o.lab_no}`}
                                      inputMode="decimal"
                                      defaultValue={o.referral_fee_inr != null ? String(Number(o.referral_fee_inr)) : ""}
                                      placeholder={String(f.fee)}
                                      disabled={setupNeeded}
                                      onBlur={(e) => {
                                        const now = e.target.value.trim();
                                        const before = o.referral_fee_inr != null ? String(Number(o.referral_fee_inr)) : "";
                                        if (now !== before) void setFee(o, now);
                                      }}
                                      onKeyDown={(e) => {
                                        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                                      }}
                                      className="h-8 w-20 rounded-md border border-line-input bg-surface px-2 text-right text-sm tabular outline-none placeholder:text-fg focus:border-focus focus:shadow-focus disabled:opacity-60"
                                    />
                                  </span>
                                ) : (
                                  <span className="tabular text-sm font-semibold">{rupees(f.fee)}</span>
                                )}
                              </TD>
                            </TR>
                          );
                        })}
                        <TR>
                          <TD colSpan={4} className="text-sm font-semibold">Total · {r.orders.length} order{r.orders.length === 1 ? "" : "s"}</TD>
                          <TD className="text-right tabular text-sm font-semibold">{rupees(r.orders.reduce((n, o) => n + grossOf(o), 0))}</TD>
                          <TD className="text-right tabular text-sm font-semibold">{rupees(r.orders.reduce((n, o) => n + conOf(o), 0))}</TD>
                          <TD className="text-right tabular text-sm font-semibold">{rupees(r.orders.reduce((n, o) => n + paidOf(o), 0))}</TD>
                          <TD className="text-right tabular text-sm font-semibold">{rupees(r.orders.reduce((n, o) => n + Math.max(0, netOf(o) - paidOf(o)), 0))}</TD>
                          <TD className="text-right tabular text-sm font-semibold">{rupees(r.earned)}</TD>
                        </TR>
                      </TBody>
                    </Table>
                    </div>
                  ) : (
                    <p className="px-5 py-4 text-sm text-fg-subtle">No referred orders {inPeriod}.</p>
                  )}
                </Card>

                <div className="grid items-start gap-4 md:grid-cols-2">
                  {paying === r.doctor.id && canEdit && !setupNeeded && !ratesError ? (
                    <PaymentForm
                      doctor={r.doctor}
                      due={r.due}
                      onCancel={() => setPaying(null)}
                      onSaved={async () => {
                        setPaying(null);
                        await latestLoad.current();
                      }}
                    />
                  ) : (
                    <Card>
                      <p className="text-sm text-fg-muted">Balance due</p>
                      <p className={`text-2xl font-semibold tabular ${r.due > 0 ? "text-danger" : "text-fg"}`}>{r.due < 0 ? `${rupees(-r.due)} paid ahead` : rupees(r.due)}</p>
                      {canEdit ? (
                        <Button className="mt-3" block icon={<HandCoins />} disabled={!live || setupNeeded || ratesError} onClick={() => setPaying(r.doctor.id)}>
                          Record payment
                        </Button>
                      ) : null}
                    </Card>
                  )}
                  <Card padded={false} className="overflow-hidden">
                    <h3 className="border-b border-line px-5 py-3 text-sm font-semibold text-fg">Payments to {r.doctor.name}</h3>
                    {r.payments.length ? (
                      <ul className="divide-y divide-line">
                        {r.payments.slice(0, 20).map((p) => (
                          <li key={p.id} className="flex items-center justify-between gap-3 px-5 py-2.5 text-sm">
                            <span className="min-w-0">
                              <span className="font-semibold tabular text-fg">{rupees(Number(p.amount_inr))}</span>
                              <span className="block text-xs text-fg-subtle">
                                {day(p.paid_on)} · {MODES.find((m) => m.value === p.mode)?.label ?? p.mode}
                                {p.reference ? ` · ${p.reference}` : ""}
                                {p.note ? ` · ${p.note}` : ""}
                              </span>
                            </span>
                            <button type="button" aria-label="Remove payment" hidden={!canEdit} onClick={() => void removePayment(p, r.doctor.name)} className="grid size-8 shrink-0 place-items-center rounded-md text-fg-subtle hover:bg-danger-soft hover:text-danger print:hidden">
                              <Trash2 className="size-4" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="px-5 py-4 text-sm text-fg-subtle">No payments yet.</p>
                    )}
                  </Card>
                </div>
              </div>
            );
          })()
        : null}

    </div>
  );
}

function PaymentForm({ doctor, due, onCancel, onSaved }: { doctor: Doctor; due: number; onCancel: () => void; onSaved: () => Promise<void> }) {
  const { toast } = useFeedback();
  const [amount, setAmount] = useState(due > 0 ? String(Math.round(due)) : "");
  const [paidOn, setPaidOn] = useState(todayIST());
  const [mode, setMode] = useState("cash");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const a = Number(amount);
    if (!a || a <= 0) return toast({ tone: "warning", title: "Enter the amount paid" });
    setBusy(true);
    const res = await db.from("lab_doctor_payouts").insert({ doctor_id: doctor.id, amount_inr: a, paid_on: paidOn, mode, reference: reference.trim() || null, note: note.trim() || null });
    setBusy(false);
    if (res.error) return toast({ tone: "danger", title: "Couldn't record the payment", description: explain(res.error, "Please try again.") });
    toast({ tone: "success", title: `${rupees(a)} paid to ${doctor.name}` });
    await onSaved();
  };
  return (
    <Card className="border-teal-200">
      <h3 className="font-semibold text-fg">Pay {doctor.name}</h3>
      <p className="mt-0.5 text-xs text-fg-subtle">Part payments are fine. The balance carries to next month.</p>
      <div className="mt-4 flex flex-col gap-3">
        <Field id="po-amount" label="Amount (₹)">
          <Input id="po-amount" inputMode="decimal" autoFocus value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} />
        </Field>
        {due > 0 && Number(amount) !== Math.round(due) ? (
          <button type="button" className="-mt-1 self-start text-xs text-accent hover:underline" onClick={() => setAmount(String(Math.round(due)))}>
            Pay full balance {rupees(Math.round(due))}
          </button>
        ) : null}
        <div className="grid grid-cols-2 gap-3">
          <Field id="po-date" label="Paid on">
            <Input id="po-date" type="date" max={todayIST()} value={paidOn} onChange={(e) => setPaidOn(e.target.value || todayIST())} />
          </Field>
          <Field id="po-mode" label="Mode">
            <Select id="po-mode" value={mode} onChange={(e) => setMode(e.target.value)}>
              {MODES.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        {mode !== "cash" ? (
          <Field id="po-ref" label="Reference" optional>
            <Input id="po-ref" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="UPI ref, cheque no…" />
          </Field>
        ) : null}
        <Field id="po-note" label="Note" optional>
          <Input id="po-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. advance for November" />
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
          <Button loading={busy} icon={<HandCoins />} onClick={() => void save()}>
            Record payment
          </Button>
        </div>
      </div>
    </Card>
  );
}
