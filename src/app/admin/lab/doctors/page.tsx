"use client";

/**
 * Referring doctors (admins): everyone who refers patients to Nova, their
 * usual cut, and how much business each sent this month, what their cut comes
 * to and what the lab owes them now. Cuts are worked out per test exactly as
 * on Doctor statements, so nothing has to be added up by hand.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ChevronRight, Plus, Search, Stethoscope } from "lucide-react";
import { Alert, Badge, Button, Card, EmptyState, Skeleton, Table, TBody, TD, TH, THead, TR } from "@/components/ds";
import { DoctorDrawer } from "@/components/lab/DoctorDrawer";
import { explain, loadDoctorTestRates } from "@/lib/lab/api";
import { rupees } from "@/lib/lab/logic";
import { referralFee, type DoctorTestPct } from "@/lib/lab/referral";
import type { LabDoctor } from "@/lib/lab/types";
import { staffSupabase as db } from "@/lib/supabase/staffClient";
import { todayIST } from "@/lib/staff";

type Invoice = { subtotal_inr: number; total_inr: number };
type Order = {
  doctor_id: string;
  visit_date: string;
  referral_fee_inr?: number | null;
  lab_visit_tests: Array<{ test_id: string; price_inr: number; status: string }>;
  lab_invoices: Invoice | Invoice[] | null;
};
type Stats = { orders: number; business: number; cut: number; owed: number; last: string | null };

const invOf = (o: Order) => (Array.isArray(o.lab_invoices) ? o.lab_invoices[0] : o.lab_invoices) ?? null;
const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

export default function ReferringDoctorsPage() {
  const [doctors, setDoctors] = useState<LabDoctor[] | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [paid, setPaid] = useState<Record<string, number>>({});
  const [testPct, setTestPct] = useState<Map<string, number | null>>(new Map());
  const [ownCuts, setOwnCuts] = useState<Map<string, DoctorTestPct>>(new Map());
  const [ratesError, setRatesError] = useState(false);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [edit, setEdit] = useState<LabDoctor | "new" | null>(null);

  const load = useCallback(async () => {
    const cols = "doctor_id, visit_date, lab_visit_tests(test_id, price_inr, status), lab_invoices(subtotal_inr, total_inr)";
    const [d, withFee, t, p, own] = await Promise.all([
      db.from("lab_doctors").select("*").order("name"),
      db.from("lab_visits").select(`${cols}, referral_fee_inr`).not("doctor_id", "is", null).neq("status", "cancelled").limit(5000),
      db.from("lab_tests").select("id, referral_pct"),
      db.from("lab_doctor_payouts").select("doctor_id, amount_inr").limit(5000),
      loadDoctorTestRates(),
    ]);
    const o = withFee.error ? await db.from("lab_visits").select(cols).not("doctor_id", "is", null).neq("status", "cancelled").limit(5000) : withFee;
    if (d.error || o.error) {
      setError(explain(d.error ?? o.error, "Couldn't load referring doctors."));
      setDoctors((x) => x ?? []);
      return;
    }
    setError("");
    setDoctors((d.data ?? []) as LabDoctor[]);
    setOwnCuts(own.rates);
    setRatesError(own.status === "error");
    setOrders((o.data ?? []) as unknown as Order[]);
    setTestPct(new Map(((t.data ?? []) as Array<{ id: string; referral_pct: number | null }>).map((x) => [x.id, x.referral_pct != null ? Number(x.referral_pct) : null])));
    const sums: Record<string, number> = {};
    for (const x of (p.error ? [] : p.data ?? []) as Array<{ doctor_id: string; amount_inr: number }>) sums[x.doctor_id] = (sums[x.doctor_id] ?? 0) + Number(x.amount_inr);
    setPaid(sums);
  }, []);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  const monthStart = `${todayIST().slice(0, 7)}-01`;
  const monthName = new Date(`${monthStart}T00:00:00Z`).toLocaleDateString("en-IN", { month: "long", timeZone: "UTC" });

  const stats = useMemo(() => {
    const out = new Map<string, Stats>();
    for (const d of doctors ?? []) {
      const pct = d.referral_pct != null ? Number(d.referral_pct) : null;
      let earned = 0;
      const s: Stats = { orders: 0, business: 0, cut: 0, owed: 0, last: null };
      for (const o of orders) {
        if (o.doctor_id !== d.id) continue;
        const inv = invOf(o);
        const net = Number(inv?.total_inr ?? 0);
        const tests = o.lab_visit_tests.filter((x) => x.status !== "cancelled");
        const fee = o.referral_fee_inr != null ? Number(o.referral_fee_inr) : referralFee(tests, testPct, pct, Number(inv?.subtotal_inr ?? net), net, ownCuts.get(d.id));
        earned += fee;
        if (!s.last || o.visit_date > s.last) s.last = o.visit_date;
        if (o.visit_date >= monthStart) {
          s.orders += 1;
          s.business += net;
          s.cut += fee;
        }
      }
      s.owed = earned - (paid[d.id] ?? 0);
      out.set(d.id, s);
    }
    return out;
  }, [doctors, orders, paid, testPct, ownCuts, monthStart]);

  const s = q.trim().toLowerCase();
  const list = (doctors ?? [])
    .filter((d) => !s || [d.name, d.clinic, d.mobile, d.qualification].some((v) => v?.toLowerCase().includes(s)))
    .sort((a, b) => Number(b.is_active) - Number(a.is_active) || (stats.get(b.id)?.business ?? 0) - (stats.get(a.id)?.business ?? 0) || a.name.localeCompare(b.name));

  const all = [...stats.values()];
  const totals = {
    active: (doctors ?? []).filter((d) => d.is_active).length,
    orders: all.reduce((n, x) => n + x.orders, 0),
    business: all.reduce((n, x) => n + x.business, 0),
    owed: all.reduce((n, x) => n + Math.max(0, x.owed), 0),
  };
  const noPct = (doctors ?? []).filter((d) => d.is_active && d.referral_pct == null);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-fg">Referring doctors</h1>
          <p className="mt-1 text-sm text-fg-subtle">Doctors who send patients to Nova, their usual cut, and what they referred this month. Click a doctor to edit their details.</p>
        </div>
        <Button size="sm" icon={<Plus />} onClick={() => setEdit("new")} disabled={!doctors}>
          New doctor
        </Button>
      </div>

      {error ? <Alert tone="danger">{error}</Alert> : null}
      {ratesError ? (
        <Alert tone="danger" title="Doctors' test cuts didn't load">
          Their cut and Owed now may be wrong until they load. Reload the page to try again.
        </Alert>
      ) : null}
      {noPct.length ? (
        <Alert tone="warning" title="Set a usual % for each doctor">
          {noPct.map((d) => d.name).join(", ")} {noPct.length === 1 ? "has" : "have"} no Referral %, so only tests with their own % (like Dengue NS1) count towards their cut. Click the doctor to set it once; every order is then worked out for you.
        </Alert>
      ) : null}

      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: "Active doctors", value: String(totals.active) },
          { label: `Referred orders in ${monthName}`, value: String(totals.orders) },
          { label: `Business from doctors in ${monthName}`, value: rupees(totals.business) },
          { label: "Owed to doctors now", value: rupees(totals.owed), warn: totals.owed > 0 },
        ].map((t) => (
          <Card key={t.label} className="py-4">
            <dt className="text-xs text-fg-subtle">{t.label}</dt>
            <dd className={`mt-1 text-2xl font-semibold tabular ${t.warn ? "text-danger" : "text-fg"}`}>{doctors ? t.value : "…"}</dd>
          </Card>
        ))}
      </dl>

      <div className="relative sm:w-72">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" aria-hidden="true" />
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label="Search doctors"
          placeholder="Search name, clinic or mobile"
          className="h-10 w-full rounded-md border border-line-input bg-surface pl-9 pr-3 text-sm text-fg shadow-xs outline-none placeholder:text-fg-subtle focus:border-focus focus:shadow-focus"
        />
      </div>

      <Card padded={false} className="overflow-hidden">
        {!doctors ? (
          <div className="p-6">
            <Skeleton className="h-40 w-full" />
          </div>
        ) : doctors.length === 0 ? (
          <EmptyState
            icon={<Stethoscope />}
            title="No referring doctors yet"
            description="Add the doctors who send patients. They appear in Referred by on New order, on reports and on Doctor statements."
            action={
              <Button icon={<Plus />} onClick={() => setEdit("new")}>
                Add the first doctor
              </Button>
            }
          />
        ) : list.length === 0 ? (
          <p className="px-4 py-6 text-sm text-fg-subtle">No doctor matches “{q}”.</p>
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>Doctor</TH>
                <TH>Mobile</TH>
                <TH className="text-right">Usual %</TH>
                <TH className="text-right">Orders in {monthName}</TH>
                <TH className="text-right">Business</TH>
                <TH className="text-right">Their cut</TH>
                <TH className="text-right">Owed now</TH>
                <TH className="text-right">
                  <span className="sr-only">Statement</span>
                </TH>
              </tr>
            </THead>
            <TBody>
              {list.map((d) => {
                const st = stats.get(d.id) ?? { orders: 0, business: 0, cut: 0, owed: 0, last: null };
                return (
                  <TR key={d.id} interactive onClick={() => setEdit(d)}>
                    <TD>
                      <span className="font-medium text-fg">{d.name}</span>
                      {d.qualification ? <span className="text-fg-subtle">, {d.qualification}</span> : null}
                      {!d.is_active ? <Badge className="ml-2">Inactive</Badge> : null}
                      <span className="block text-xs text-fg-subtle">
                        {[d.clinic, st.last ? `Last referral ${day(st.last)}` : "No referrals yet"].filter(Boolean).join(" · ")}
                      </span>
                    </TD>
                    <TD className="text-sm text-fg-muted">{d.mobile ?? ""}</TD>
                    <TD className="text-right tabular">
                      {d.referral_pct != null ? `${Number(d.referral_pct)}%` : <Badge tone="warning">Not set</Badge>}
                      {ownCuts.get(d.id)?.size ? <span className="block text-xs font-normal text-fg-subtle">+ {ownCuts.get(d.id)?.size} test{ownCuts.get(d.id)?.size === 1 ? "" : "s"} different</span> : null}
                    </TD>
                    <TD className="text-right tabular">{st.orders || <span className="text-fg-subtle">0</span>}</TD>
                    <TD className="text-right tabular">{st.business ? rupees(st.business) : <span className="text-fg-subtle">-</span>}</TD>
                    <TD className="text-right tabular">{st.cut ? rupees(st.cut) : <span className="text-fg-subtle">-</span>}</TD>
                    <TD className={`text-right font-medium tabular ${st.owed > 0 ? "text-danger" : "text-fg-subtle"}`}>{st.owed > 0 ? rupees(st.owed) : "Nil"}</TD>
                    <TD className="text-right">
                      <Link
                        href={`/admin/lab/referrals/?doctor=${d.id}`}
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center gap-0.5 whitespace-nowrap text-sm font-medium text-accent hover:underline"
                      >
                        Statement
                        <ChevronRight className="size-4" aria-hidden="true" />
                      </Link>
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
      </Card>

      {edit ? <DoctorDrawer value={edit} onClose={() => setEdit(null)} onSaved={load} /> : null}
    </div>
  );
}
