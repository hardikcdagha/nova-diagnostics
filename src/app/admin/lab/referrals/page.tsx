"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Download, Printer, Stethoscope } from "lucide-react";
import { Alert, Button, Card, EmptyState, Input, Skeleton, Table, TBody, TD, TH, THead, TR } from "@/components/ds";
import { explain, LabError } from "@/lib/lab/api";
import { rupees } from "@/lib/lab/logic";
import { staffSupabase } from "@/lib/supabase/staffClient";
import { todayIST } from "@/lib/staff";
import { useStaff } from "@/components/admin/AdminLayoutShell";

type Visit = {
  id: string;
  lab_no: string;
  visit_date: string;
  patient_name: string;
  doctor_name: string | null;
  status: string;
  lab_visit_tests: Array<{ test_name: string; status: string }>;
  patient_id: string | null;
  mobile: string | null;
  lab_invoices: Inv | Inv[] | null;
};
type Pay = { amount_inr: number; received_at: string };
type Inv = { subtotal_inr: number; discount_inr: number; total_inr: number; lab_payments: Pay[] };

const monthBounds = (m: string) => {
  const [y, mo] = m.split("-").map(Number);
  const last = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  return { from: `${m}-01`, to: `${m}-${String(last).padStart(2, "0")}` };
};
const invOf = (v: Visit) => (Array.isArray(v.lab_invoices) ? v.lab_invoices[0] : v.lab_invoices) ?? null;
const total = (v: Visit) => Number(invOf(v)?.total_inr ?? 0);
// Spec section 7: receipts and refunds as of now; outstanding = net billed - net paid.
const money = (v: Visit) => {
  const inv = invOf(v);
  const pays = inv?.lab_payments ?? [];
  const receipts = pays.filter((p) => Number(p.amount_inr) > 0).reduce((n, p) => n + Number(p.amount_inr), 0);
  const refunds = -pays.filter((p) => Number(p.amount_inr) < 0).reduce((n, p) => n + Number(p.amount_inr), 0);
  const gross = Number(inv?.subtotal_inr ?? 0);
  const discount = Number(inv?.discount_inr ?? 0);
  const net = Number(inv?.total_inr ?? 0);
  return { gross, discount, net, receipts, refunds, paid: receipts - refunds, due: net - (receipts - refunds) };
};
const patientKey = (v: Visit) => v.patient_id ?? `${v.mobile ?? v.id}|${v.patient_name.trim().toLowerCase()}`;
const who = (v: Visit) => v.doctor_name?.split(",")[0].trim() || "Walk-in / no referrer";

export default function ReferralsPage() {
  const { isAdmin } = useStaff();
  const [month, setMonth] = useState(todayIST().slice(0, 7));
  const [visits, setVisits] = useState<Visit[]>([]);
  const [doctor, setDoctor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const { from, to } = monthBounds(month);
      const res = await staffSupabase
        .from("lab_visits")
        .select("id, lab_no, visit_date, patient_name, patient_id, mobile, doctor_name, status, lab_visit_tests(test_name, status), lab_invoices(subtotal_inr, discount_inr, total_inr, lab_payments(amount_inr, received_at))")
        .gte("visit_date", from)
        .lte("visit_date", to)
        .neq("status", "cancelled")
        .order("visit_date")
        .order("lab_no");
      if (res.error) throw new LabError(explain(res.error, "Couldn't load referrals."));
      setVisits((res.data ?? []) as unknown as Visit[]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load referrals.");
    } finally {
      setLoading(false);
    }
  }, [month]);
  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  const summary = useMemo(() => {
    type S = { name: string; patients: Set<string>; visits: number; tests: number; gross: number; discount: number; net: number; receipts: number; refunds: number; due: number };
    const m = new Map<string, S>();
    for (const v of visits) {
      const k = who(v);
      const row = m.get(k) ?? { name: k, patients: new Set<string>(), visits: 0, tests: 0, gross: 0, discount: 0, net: 0, receipts: 0, refunds: 0, due: 0 };
      const mo = money(v);
      row.patients.add(patientKey(v));
      row.visits += 1;
      row.tests += v.lab_visit_tests.filter((t) => t.status !== "cancelled").length;
      row.gross += mo.gross;
      row.discount += mo.discount;
      row.net += mo.net;
      row.receipts += mo.receipts;
      row.refunds += mo.refunds;
      row.due += mo.due;
      m.set(k, row);
    }
    return [...m.values()].sort((a, b) => b.visits - a.visits);
  }, [visits]);
  const overallPatients = useMemo(() => new Set(visits.map(patientKey)).size, [visits]);

  const mine = doctor ? visits.filter((v) => who(v) === doctor) : [];
  const monthText = new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });

  const print = () => {
    document.body.classList.add("print-receipt");
    window.print();
    window.setTimeout(() => document.body.classList.remove("print-receipt"), 500);
  };

  const download = () => {
    const rows = doctor
      ? [["Date", "Lab no.", "Patient", "Tests", "Billed (INR)", "Paid (INR)", "Due (INR)"], ...mine.map((v) => [v.visit_date, v.lab_no, v.patient_name, v.lab_visit_tests.filter((t) => t.status !== "cancelled").map((t) => t.test_name).join("; "), total(v), money(v).paid, money(v).due])]
      : [
          ["Referred by", "Unique patients", "Orders", "Tests", "Gross (INR)", "Discounts (INR)", "Net billed (INR)", "Received (INR)", "Refunds (INR)", "Outstanding (INR)"],
          ...summary.map((s) => [s.name, s.patients.size, s.visits, s.tests, s.gross, s.discount, s.net, s.receipts, s.refunds, s.due]),
        ];
    const text = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `nova-referrals-${month}${doctor ? `-${doctor.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}` : ""}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-fg">Doctor statements</h1>
          <p className="mt-1 text-sm text-fg-subtle">Patients, tests, billing and dues by referring doctor for orders registered in the month (India time). Received and outstanding are as of now.</p>
          {isAdmin ? (
            <Link href="/admin/lab/payouts" className="mt-1 inline-flex text-sm font-medium text-accent hover:underline">
              Doctor payouts: referral fees and balances →
            </Link>
          ) : null}
        </div>
        <div className="flex gap-2">
          <Input type="month" aria-label="Month" value={month} max={todayIST().slice(0, 7)} onChange={(e) => { setMonth(e.target.value || todayIST().slice(0, 7)); setDoctor(null); }} className="w-44" />
          <Button variant="secondary" size="sm" icon={<Download />} onClick={download} disabled={loading || !visits.length}>
            CSV
          </Button>
          <Button size="sm" icon={<Printer />} onClick={print} disabled={loading || !visits.length}>
            Print
          </Button>
        </div>
      </div>

      {error ? <Alert tone="danger">{error}</Alert> : null}

      {loading && !visits.length ? (
        <Skeleton className="h-72 w-full" />
      ) : !visits.length ? (
        <Card padded={false}>
          <EmptyState icon={<Stethoscope />} title="No visits this month" description="Referrals appear here once patients are registered with a referring doctor." />
        </Card>
      ) : (
        <div id="print-area" className="print:bg-white print:p-4 print:text-black">
          <h2 className="mb-3 hidden text-lg font-bold print:block">
            Nova Diagnostics · {doctor ? `Statement for ${doctor}` : "Referral summary"} · {monthText}
          </h2>
          {doctor ? (
            <Card padded={false} className="overflow-hidden">
              <div className="flex items-center justify-between border-b border-line px-5 py-3 print:hidden">
                <button type="button" onClick={() => setDoctor(null)} className="inline-flex items-center gap-1.5 text-sm font-medium text-accent hover:underline">
                  <ArrowLeft className="size-4" aria-hidden="true" /> All doctors
                </button>
                <h2 className="font-semibold text-fg">
                  {doctor} · {monthText}
                </h2>
              </div>
              <Table>
                <THead>
                  <tr>
                    <TH>Date</TH>
                    <TH>Lab no.</TH>
                    <TH>Patient</TH>
                    <TH>Tests</TH>
                    <TH className="text-right">Billed</TH>
                    <TH className="text-right">Paid</TH>
                    <TH className="text-right">Due</TH>
                  </tr>
                </THead>
                <TBody>
                  {mine.map((v) => (
                    <TR key={v.id}>
                      <TD className="whitespace-nowrap text-sm">{v.visit_date}</TD>
                      <TD className="font-mono text-sm">
                        <Link href={`/admin/lab/visit/?id=${v.id}`} className="hover:text-accent">
                          {v.lab_no}
                        </Link>
                      </TD>
                      <TD className="text-sm">{v.patient_name}</TD>
                      <TD className="max-w-xs text-sm text-fg-muted">{v.lab_visit_tests.filter((t) => t.status !== "cancelled").map((t) => t.test_name).join(", ")}</TD>
                      <TD className="text-right tabular">{rupees(total(v))}</TD>
                      <TD className="text-right tabular">{rupees(money(v).paid)}</TD>
                      <TD className={`text-right tabular ${money(v).due > 0 ? "text-danger" : ""}`}>{rupees(money(v).due)}</TD>
                    </TR>
                  ))}
                  <TR>
                    <TD colSpan={4} className="font-semibold">
                      {new Set(mine.map(patientKey)).size} patients · {mine.length} orders
                    </TD>
                    <TD className="text-right font-semibold tabular">{rupees(mine.reduce((n, v) => n + total(v), 0))}</TD>
                    <TD className="text-right font-semibold tabular">{rupees(mine.reduce((n, v) => n + money(v).paid, 0))}</TD>
                    <TD className="text-right font-semibold tabular">{rupees(mine.reduce((n, v) => n + money(v).due, 0))}</TD>
                  </TR>
                </TBody>
              </Table>
            </Card>
          ) : (
            <Card padded={false} className="overflow-hidden">
              <Table>
                <THead>
                  <tr>
                    <TH>Referred by</TH>
                    <TH className="text-right">Patients</TH>
                    <TH className="text-right">Orders</TH>
                    <TH className="text-right">Tests</TH>
                    <TH className="text-right">Gross</TH>
                    <TH className="text-right">Discounts</TH>
                    <TH className="text-right">Net billed</TH>
                    <TH className="text-right">Received</TH>
                    <TH className="text-right">Outstanding</TH>
                    <TH className="text-right print:hidden">Statement</TH>
                  </tr>
                </THead>
                <TBody>
                  {summary.map((s) => (
                    <TR key={s.name}>
                      <TD className="font-medium">{s.name}</TD>
                      <TD className="text-right tabular">{s.patients.size}</TD>
                      <TD className="text-right tabular">{s.visits}</TD>
                      <TD className="text-right tabular">{s.tests}</TD>
                      <TD className="text-right tabular">{rupees(s.gross)}</TD>
                      <TD className="text-right tabular">{s.discount ? `-${rupees(s.discount)}` : "-"}</TD>
                      <TD className="text-right tabular font-medium">{rupees(s.net)}</TD>
                      <TD className="text-right tabular">
                        {rupees(s.receipts - s.refunds)}
                        {s.refunds ? <span className="block text-xs text-fg-subtle">after {rupees(s.refunds)} refunds</span> : null}
                      </TD>
                      <TD className={`text-right tabular ${s.due > 0 ? "font-semibold text-danger" : s.due < 0 ? "text-success" : ""}`}>{s.due < 0 ? `${rupees(-s.due)} credit` : rupees(s.due)}</TD>
                      <TD className="text-right print:hidden">
                        <Button size="sm" variant="ghost" onClick={() => setDoctor(s.name)}>
                          Open
                        </Button>
                      </TD>
                    </TR>
                  ))}
                  <TR>
                    <TD className="font-semibold">Total</TD>
                    <TD className="text-right font-semibold tabular" title="Each patient counted once across all doctors">{overallPatients}</TD>
                    <TD className="text-right font-semibold tabular">{visits.length}</TD>
                    <TD className="text-right font-semibold tabular">{summary.reduce((n, s) => n + s.tests, 0)}</TD>
                    <TD className="text-right font-semibold tabular">{rupees(summary.reduce((n, s) => n + s.gross, 0))}</TD>
                    <TD className="text-right font-semibold tabular">-{rupees(summary.reduce((n, s) => n + s.discount, 0))}</TD>
                    <TD className="text-right font-semibold tabular">{rupees(summary.reduce((n, s) => n + s.net, 0))}</TD>
                    <TD className="text-right font-semibold tabular">{rupees(summary.reduce((n, s) => n + s.receipts - s.refunds, 0))}</TD>
                    <TD className="text-right font-semibold tabular">{rupees(summary.reduce((n, s) => n + s.due, 0))}</TD>
                    <TD className="print:hidden" />
                  </TR>
                </TBody>
              </Table>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
