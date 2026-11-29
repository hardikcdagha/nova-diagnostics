"use client";

/**
 * Doctor statements (admins only): one page per month for referring doctors.
 * Orders and billing they sent, their referral fees, payments made to them
 * (part payments any time), anything carried from earlier months and the
 * balance due. Fees come from each order: the amount saved when it was made,
 * or the doctor's % of the bill after discount.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Download, HandCoins, Printer, Trash2, Wallet } from "lucide-react";
import { Alert, Badge, Button, Card, EmptyState, Field, Input, Select, Skeleton, Table, TBody, TD, TH, THead, TR, useFeedback } from "@/components/ds";
import { useStaff } from "@/components/admin/AdminLayoutShell";
import { explain } from "@/lib/lab/api";
import { rupees } from "@/lib/lab/logic";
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
  lab_visit_tests: Array<{ test_name: string; status: string }>;
  lab_invoices: { total_inr: number } | Array<{ total_inr: number }> | null;
};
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
const netOf = (o: Order) => Number((Array.isArray(o.lab_invoices) ? o.lab_invoices[0] : o.lab_invoices)?.total_inr ?? 0);

export default function DoctorStatementsPage() {
  const { isAdmin } = useStaff();
  const { toast, confirm } = useFeedback();
  const [month, setMonth] = useState(todayIST().slice(0, 7));
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [payouts, setPayouts] = useState<Payout[]>([]);
  const [setupNeeded, setSetupNeeded] = useState(false);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [paying, setPaying] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError("");
    const to = monthEnd(month);
    const cols = "id, lab_no, visit_date, patient_name, doctor_id, doctor_name, lab_visit_tests(test_name, status), lab_invoices(total_inr)";
    const [d, withFee, p] = await Promise.all([
      db.from("lab_doctors").select("id, name, qualification, clinic, referral_pct, is_active").order("name"),
      db.from("lab_visits").select(`${cols}, referral_fee_inr`).not("doctor_id", "is", null).neq("status", "cancelled").lte("visit_date", to).order("visit_date").limit(5000),
      db.from("lab_doctor_payouts").select("id, doctor_id, amount_inr, paid_on, mode, reference, note").lte("paid_on", to).order("paid_on", { ascending: false }).limit(5000),
    ]);
    // Before the referral-fee migration: fees come from each doctor's % and payments can't be kept yet.
    const o: { data: unknown; error: { message?: string; code?: string } | null } = withFee.error
      ? await db.from("lab_visits").select(cols).not("doctor_id", "is", null).neq("status", "cancelled").lte("visit_date", to).order("visit_date").limit(5000)
      : withFee;
    setSetupNeeded(Boolean(withFee.error || p.error));
    if (d.error || o.error) {
      setError(explain(d.error ?? o.error, "Couldn't load doctor payouts."));
      setOrders([]);
      return;
    }
    setDoctors((d.data ?? []) as Doctor[]);
    setOrders((o.data ?? []) as unknown as Order[]);
    setPayouts(p.error ? [] : ((p.data ?? []) as Payout[]));
  }, [month]);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  const feeOf = useCallback(
    (o: Order) => {
      if (o.referral_fee_inr != null) return { fee: Number(o.referral_fee_inr), auto: false };
      const pct = doctors.find((d) => d.id === o.doctor_id)?.referral_pct;
      return { fee: pct != null ? Math.round((netOf(o) * Number(pct)) / 100) : 0, auto: true };
    },
    [doctors],
  );

  const from = `${month}-01`;
  const rows = useMemo(() => {
    if (!orders) return [];
    return doctors
      .map((d) => {
        const mine = orders.filter((o) => o.doctor_id === d.id);
        const inMonth = mine.filter((o) => o.visit_date >= from);
        const before = mine.filter((o) => o.visit_date < from);
        const paidAll = payouts.filter((p) => p.doctor_id === d.id);
        const earned = inMonth.reduce((n, o) => n + feeOf(o).fee, 0);
        const earnedBefore = before.reduce((n, o) => n + feeOf(o).fee, 0);
        const paidMonth = paidAll.filter((p) => p.paid_on >= from).reduce((n, p) => n + Number(p.amount_inr), 0);
        const paidBefore = paidAll.filter((p) => p.paid_on < from).reduce((n, p) => n + Number(p.amount_inr), 0);
        const carried = earnedBefore - paidBefore;
        const billed = inMonth.reduce((n, o) => n + netOf(o), 0);
        return { doctor: d, orders: inMonth, billed, earned, paidMonth, carried, due: carried + earned - paidMonth, payments: paidAll };
      })
      .filter((r) => r.orders.length || r.carried || r.paidMonth || r.payments.some((p) => p.paid_on >= from))
      .sort((a, b) => b.due - a.due);
  }, [orders, payouts, doctors, feeOf, from]);

  const totals = rows.reduce((t, r) => ({ billed: t.billed + r.billed, earned: t.earned + r.earned, paid: t.paid + r.paidMonth, due: t.due + r.due }), { billed: 0, earned: 0, paid: 0, due: 0 });
  const noRate = rows.filter((r) => r.doctor.referral_pct == null && r.orders.some((o) => o.referral_fee_inr == null));
  const monthText = new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });

  const download = () => {
    const lines = [
      ["Doctor", "Orders", "Billed (INR)", "Fee (INR)", "From earlier (INR)", "Paid (INR)", "Balance due (INR)"],
      ...rows.map((r) => [r.doctor.name, r.orders.length, r.billed, r.earned, r.carried, r.paidMonth, r.due]),
      [],
      ["Doctor", "Date", "Lab no.", "Patient", "Tests", "Bill (INR)", "Fee (INR)"],
      ...rows.flatMap((r) => r.orders.map((o) => [r.doctor.name, o.visit_date, o.lab_no, o.patient_name, o.lab_visit_tests.filter((t) => t.status !== "cancelled").map((t) => t.test_name).join("; "), netOf(o), feeOf(o).fee])),
    ];
    const text = lines.map((l) => l.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `nova-doctor-statements-${month}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const setFee = async (o: Order, value: string) => {
    const v = value.trim() === "" ? null : Math.max(0, Number(value) || 0);
    const res = await db.from("lab_visits").update({ referral_fee_inr: v }).eq("id", o.id);
    if (res.error) return toast({ tone: "danger", title: "Couldn't change the fee", description: explain(res.error, "Please try again.") });
    setOrders((list) => (list ?? []).map((x) => (x.id === o.id ? { ...x, referral_fee_inr: v } : x)));
  };

  const removePayment = async (p: Payout, name: string) => {
    const ok = await confirm({ title: `Remove this ${rupees(Number(p.amount_inr))} payment?`, description: `Paid to ${name} on ${day(p.paid_on)}. Only remove it if it was entered by mistake.`, confirmLabel: "Remove payment", tone: "danger" });
    if (!ok) return;
    const res = await db.from("lab_doctor_payouts").delete().eq("id", p.id);
    if (res.error) return toast({ tone: "danger", title: "Couldn't remove", description: explain(res.error, "Please try again.") });
    setPayouts((list) => list.filter((x) => x.id !== p.id));
  };

  if (!isAdmin) {
    return (
      <Card padded={false}>
        <EmptyState icon={<Wallet />} title="Admins only" description="Doctor statements are visible to admins." />
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-fg">Doctor statements</h1>
          <p className="mt-1 text-sm text-fg-subtle">Orders each doctor referred in {monthText}, their fees, what you&apos;ve paid them and the balance due. Fees are worked out on each order, so there&apos;s nothing to calculate.</p>
        </div>
        <div className="flex gap-2 print:hidden">
          <Input type="month" aria-label="Month" value={month} max={todayIST().slice(0, 7)} onChange={(e) => { setMonth(e.target.value || todayIST().slice(0, 7)); setOpen(null); }} className="w-44" />
          <Button variant="secondary" size="sm" icon={<Download />} onClick={download} disabled={!rows.length}>
            CSV
          </Button>
          <Button variant="secondary" size="sm" icon={<Printer />} onClick={() => window.print()} disabled={!rows.length}>
            Print
          </Button>
        </div>
      </div>

      {error ? <Alert tone="danger">{error}</Alert> : null}
      {setupNeeded ? (
        <Alert tone="warning" title="One database update needed">
          Fees below are worked out from each doctor&apos;s %, but payments can&apos;t be recorded and fees can&apos;t be changed per order until the referral-fee update is applied.
        </Alert>
      ) : null}
      {noRate.length ? (
        <Alert tone="info">
          No referral % set for {noRate.map((r) => r.doctor.name).join(", ")}, so their fees show as ₹0. Set it in{" "}
          <Link href="/admin/lab/master?tab=doctors" className="font-medium text-accent hover:underline">
            Referring doctors
          </Link>
          , or type the fee on each order below.
        </Alert>
      ) : null}

      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: `Billed for referred orders`, value: totals.billed },
          { label: `Doctors' fees for ${monthText.split(" ")[0]}`, value: totals.earned },
          { label: "Paid to doctors this month", value: totals.paid },
          { label: "Balance due now", value: totals.due, strong: true },
        ].map((t) => (
          <Card key={t.label} className="py-4">
            <dt className="text-xs text-fg-subtle">{t.label}</dt>
            <dd className={`mt-1 text-2xl font-semibold tabular ${t.strong && t.value > 0 ? "text-danger" : "text-fg"}`}>{rupees(t.value)}</dd>
          </Card>
        ))}
      </dl>

      <Card padded={false} className="overflow-hidden">
        {!orders ? (
          <div className="p-6">
            <Skeleton className="h-40 w-full" />
          </div>
        ) : rows.length === 0 ? (
          <EmptyState icon={<HandCoins />} title="No referred orders this month" description="When an order has a referring doctor, it appears here with the doctor's fee." />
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
                    <button type="button" onClick={() => setOpen(open === r.doctor.id ? null : r.doctor.id)} className="text-left font-medium text-fg hover:text-accent">
                      {r.doctor.name}
                    </button>
                    <span className="block text-xs text-fg-subtle">{r.doctor.referral_pct != null ? `${Number(r.doctor.referral_pct)}% of bill` : "No rate set"}</span>
                  </TD>
                  <TD className="text-right tabular">{r.orders.length}</TD>
                  <TD className="text-right tabular">{rupees(r.billed)}</TD>
                  <TD className="text-right tabular">{rupees(r.earned)}</TD>
                  <TD className="text-right tabular text-fg-muted">{r.carried ? rupees(r.carried) : "-"}</TD>
                  <TD className="text-right tabular">{r.paidMonth ? rupees(r.paidMonth) : "-"}</TD>
                  <TD className={`text-right tabular font-semibold ${r.due > 0 ? "text-danger" : r.due < 0 ? "text-success" : "text-fg"}`}>
                    {r.due < 0 ? `${rupees(-r.due)} paid ahead` : rupees(r.due)}
                  </TD>
                  <TD className="text-right print:hidden">
                    <div className="flex justify-end gap-2">
                      <Button size="sm" variant="secondary" onClick={() => setOpen(open === r.doctor.id ? null : r.doctor.id)}>
                        {open === r.doctor.id ? "Hide" : "Details"}
                      </Button>
                      <Button size="sm" icon={<HandCoins />} disabled={setupNeeded} onClick={() => { setOpen(r.doctor.id); setPaying(r.doctor.id); }}>
                        Record payment
                      </Button>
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
            if (!r) return null;
            return (
              <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
                <Card padded={false} className="overflow-hidden">
                  <div className="border-b border-line px-5 py-3">
                    <h2 className="font-semibold text-fg">{r.doctor.name} · orders in {monthText}</h2>
                    <p className="text-xs text-fg-subtle">Change a fee if this order was agreed differently. Clear it to go back to the doctor&apos;s %.</p>
                  </div>
                  {r.orders.length ? (
                    <Table>
                      <THead>
                        <tr>
                          <TH>Date</TH>
                          <TH>Order</TH>
                          <TH className="text-right">Bill</TH>
                          <TH className="text-right">Fee</TH>
                        </tr>
                      </THead>
                      <TBody>
                        {r.orders.map((o) => {
                          const f = feeOf(o);
                          return (
                            <TR key={o.id}>
                              <TD className="whitespace-nowrap text-sm">{day(o.visit_date)}</TD>
                              <TD>
                                <Link href={`/admin/lab/visit/?id=${o.id}`} className="font-mono text-sm font-semibold text-fg hover:text-accent">
                                  {o.lab_no}
                                </Link>
                                <span className="block text-xs text-fg-subtle">
                                  {o.patient_name} · {o.lab_visit_tests.filter((t) => t.status !== "cancelled").map((t) => t.test_name).join(", ")}
                                </span>
                              </TD>
                              <TD className="text-right tabular text-sm">{rupees(netOf(o))}</TD>
                              <TD className="text-right">
                                <span className="inline-flex items-center gap-2">
                                  {f.auto ? <Badge>auto</Badge> : null}
                                  <input
                                    key={`${o.id}-${o.referral_fee_inr ?? "auto"}`}
                                    aria-label={`Fee for ${o.lab_no}`}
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
                                    className="h-8 w-24 rounded-md border border-line-input bg-surface px-2 text-right text-sm tabular outline-none placeholder:text-fg focus:border-focus focus:shadow-focus disabled:opacity-60"
                                  />
                                </span>
                              </TD>
                            </TR>
                          );
                        })}
                      </TBody>
                    </Table>
                  ) : (
                    <p className="px-5 py-4 text-sm text-fg-subtle">No referred orders this month.</p>
                  )}
                </Card>

                <div className="flex flex-col gap-4">
                  {paying === r.doctor.id ? (
                    <PaymentForm
                      doctor={r.doctor}
                      due={r.due}
                      onCancel={() => setPaying(null)}
                      onSaved={async () => {
                        setPaying(null);
                        await load();
                      }}
                    />
                  ) : (
                    <Card>
                      <p className="text-sm text-fg-muted">Balance due</p>
                      <p className={`text-2xl font-semibold tabular ${r.due > 0 ? "text-danger" : "text-fg"}`}>{r.due < 0 ? `${rupees(-r.due)} paid ahead` : rupees(r.due)}</p>
                      <Button className="mt-3" block icon={<HandCoins />} disabled={setupNeeded} onClick={() => setPaying(r.doctor.id)}>
                        Record payment
                      </Button>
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
                            <button type="button" aria-label="Remove payment" onClick={() => void removePayment(p, r.doctor.name)} className="grid size-8 shrink-0 place-items-center rounded-md text-fg-subtle hover:bg-danger-soft hover:text-danger print:hidden">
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
