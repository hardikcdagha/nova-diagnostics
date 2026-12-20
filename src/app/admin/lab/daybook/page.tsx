"use client";

import { formatDateOnly, shiftDay } from "@/lib/format";
import { useCallback, useEffect, useRef, useMemo, useState } from "react";
import Link from "next/link";
import { Printer, RefreshCw, Wallet } from "lucide-react";
import { Alert, Button, Card, EmptyState, Input, Skeleton, Table, TBody, TD, TH, THead, TR } from "@/components/ds";
import { explain, LabError } from "@/lib/lab/api";
import { rupees } from "@/lib/lab/logic";
import { PAYMENT_MODES } from "@/lib/lab/types";
import { staffSupabase } from "@/lib/supabase/staffClient";
import { todayIST } from "@/lib/staff";

type Pay = {
  id: string;
  amount_inr: number;
  mode: string;
  reference: string | null;
  received_at: string;
  lab_invoices: { bill_no: string; created_at: string; visit_id: string; lab_visits: { id: string; lab_no: string; patient_name: string } | null } | null;
};
type Bill = {
  id: string;
  bill_no: string;
  subtotal_inr: number;
  discount_inr: number;
  total_inr: number;
  bill_to: string;
  account_name: string | null;
  discount_note: string | null;
  created_at: string;
  lab_visits: { id: string; lab_no: string; patient_name: string; status: string } | null;
};

const time = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
const modeLabel = (m: string) => PAYMENT_MODES.find((x) => x.value === m)?.label ?? m;

export default function DayBookPage() {
  const [date, setDate] = useState(todayIST());
  const [pays, setPays] = useState<Pay[]>([]);
  const [bills, setBills] = useState<Bill[]>([]);
  const [balances, setBalances] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const request = useRef(0);
  const load = useCallback(async () => {
    const id = ++request.current;
    setLoading(true);
    setError("");
    try {
      const from = new Date(`${date}T00:00:00+05:30`).toISOString();
      const to = new Date(`${shiftDay(date, 1)}T00:00:00+05:30`).toISOString();
      const [p, b] = await Promise.all([
        staffSupabase
          .from("lab_payments")
          .select("id, amount_inr, mode, reference, received_at, lab_invoices(bill_no, created_at, visit_id, lab_visits(id, lab_no, patient_name))")
          .gte("received_at", from)
          .lt("received_at", to)
          .order("received_at"),
        staffSupabase
          .from("lab_invoices")
          .select("id, bill_no, subtotal_inr, discount_inr, total_inr, bill_to, account_name, discount_note, created_at, lab_visits(id, lab_no, patient_name, status)")
          .gte("created_at", from)
          .lt("created_at", to)
          .order("created_at"),
      ]);
      if (p.error) throw new LabError(explain(p.error, "Couldn't load payments."));
      if (b.error) throw new LabError(explain(b.error, "Couldn't load bills."));
      const billRows = (b.data ?? []) as unknown as Bill[];
      if (id !== request.current) return;
      let amounts: Record<string, number> = {};
      if (billRows.length) {
        const bal = await staffSupabase.from("lab_invoice_balances").select("invoice_id, balance_inr").in("invoice_id", billRows.map((x) => x.id));
        if (id !== request.current) return;
        if (bal.error) throw new LabError(explain(bal.error, "Couldn’t load balances."));
        amounts = Object.fromEntries((bal.data ?? []).filter((x) => x.balance_inr != null && Number.isFinite(Number(x.balance_inr)))
          .map((x) => [x.invoice_id, Number(x.balance_inr)]));
      }
      setBalances(amounts);
      setPays((p.data ?? []) as unknown as Pay[]);
      setBills(billRows);
    } catch (e) {
      if (id !== request.current) return;
      setError(e instanceof Error ? e.message : "Couldn't load the day book.");
    } finally {
      if (id === request.current) setLoading(false);
    }
  }, [date]);
  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  const sum = useMemo(() => {
    const byMode: Record<string, number> = {};
    let received = 0;
    let refunds = 0;
    let oldDues = 0;
    for (const p of pays) {
      const n = Number(p.amount_inr);
      byMode[p.mode] = (byMode[p.mode] ?? 0) + n;
      if (n < 0) refunds += n;
      else received += n;
      const billDay = p.lab_invoices ? new Date(p.lab_invoices.created_at).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) : date;
      if (billDay < date && n > 0) oldDues += n;
    }
    const live = bills.filter((b) => b.lab_visits?.status !== "cancelled");
    return {
      byMode,
      received,
      refunds,
      net: received + refunds,
      oldDues,
      billed: live.reduce((n, b) => n + Number(b.total_inr), 0),
      discount: live.reduce((n, b) => n + Number(b.discount_inr), 0),
      onAccount: live.filter((b) => b.bill_to === "account").reduce((n, b) => n + Number(b.total_inr), 0),
      dueToday: live.some((b) => balances[b.id] == null) ? null : live.reduce((n, b) => n + Math.max(0, balances[b.id] ?? 0), 0),
      count: live.length,
    };
  }, [pays, bills, balances, date]);

  const print = () => {
    document.body.classList.add("print-receipt");
    window.print();
    window.setTimeout(() => document.body.classList.remove("print-receipt"), 500);
  };

  const today = date === todayIST();
  const shortDate = formatDateOnly(date);
  const dayText = new Date(`${date}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-fg">Day book</h1>
          <p className="mt-1 text-sm text-fg-subtle">Money in and out for the day, for closing the counter.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Input type="date" aria-label="Date" value={date} max={todayIST()} onChange={(e) => setDate(e.target.value || todayIST())} className="w-44" />
          <Button variant="secondary" size="sm" icon={<RefreshCw />} loading={loading} onClick={() => void load()}>
            Refresh
          </Button>
          <Button size="sm" icon={<Printer />} onClick={print} disabled={loading || !!error}>
            Print
          </Button>
        </div>
      </div>

      {error ? <Alert tone="danger">{error}</Alert> : null}

      {error ? null : loading ? (
        <Skeleton className="h-80 w-full" />
      ) : (
        <div id="print-area" className="flex flex-col gap-6 print:gap-3 print:bg-white print:p-4 print:text-black">
          <h2 className="hidden text-lg font-bold print:block">Nova Diagnostics · Day book · {dayText}</h2>

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Tile label="Net received" value={rupees(sum.net)} sub={sum.refunds ? `${rupees(sum.received)} in, ${rupees(-sum.refunds)} refunded` : `${pays.length} payment${pays.length === 1 ? "" : "s"}`} />
            <Tile label={today ? "Billed today" : `Billed on ${shortDate}`} value={rupees(sum.billed)} sub={`${sum.count} bill${sum.count === 1 ? "" : "s"} · discount ${rupees(sum.discount)}`} />
            <Tile label={today ? "Due from today’s bills" : "Due from these bills"} value={sum.dueToday == null ? "Unavailable" : rupees(sum.dueToday)} sub={sum.onAccount ? `${rupees(sum.onAccount)} on account` : "Still to collect"} />
            <Tile label="Old dues collected" value={rupees(sum.oldDues)} sub="For bills from earlier days" />
          </div>

          <Card>
            <h2 className="font-semibold text-fg">By payment mode</h2>
            {Object.keys(sum.byMode).length ? (
              <dl className="mt-3 grid gap-2 sm:grid-cols-3">
                {Object.entries(sum.byMode)
                  .sort((a, b) => b[1] - a[1])
                  .map(([m, n]) => (
                    <div key={m} className="flex justify-between rounded-md border border-line px-3 py-2 text-sm">
                      <dt className="text-fg-muted">{modeLabel(m)}</dt>
                      <dd className="font-semibold tabular">{rupees(n)}</dd>
                    </div>
                  ))}
              </dl>
            ) : (
              <p className="mt-2 text-sm text-fg-subtle">No payments on this day.</p>
            )}
            <p className="mt-3 text-sm text-fg-muted">
              Cash to count in the drawer: <b className="text-fg">{rupees(sum.byMode.cash ?? 0)}</b>
            </p>
          </Card>

          <Card padded={false} className="overflow-hidden">
            <h2 className="border-b border-line px-5 py-3 font-semibold text-fg">Payments</h2>
            {pays.length ? (
              <Table>
                <THead>
                  <tr>
                    <TH>Time</TH>
                    <TH>Bill</TH>
                    <TH>Patient</TH>
                    <TH>Mode</TH>
                    <TH className="text-right">Amount</TH>
                  </tr>
                </THead>
                <TBody>
                  {pays.map((p) => (
                    <TR key={p.id}>
                      <TD className="text-sm">{time(p.received_at)}</TD>
                      <TD className="font-mono text-sm">
                        {p.lab_invoices?.lab_visits ? (
                          <Link href={`/admin/lab/visit/?id=${p.lab_invoices.lab_visits.id}`} className="hover:text-accent">
                            {p.lab_invoices.bill_no}
                          </Link>
                        ) : (
                          p.lab_invoices?.bill_no
                        )}
                      </TD>
                      <TD className="text-sm">{p.lab_invoices?.lab_visits?.patient_name}</TD>
                      <TD className="text-sm">
                        {Number(p.amount_inr) < 0 ? "Refund · " : ""}
                        {modeLabel(p.mode)}
                        {p.reference ? ` · ${p.reference}` : ""}
                      </TD>
                      <TD className="text-right tabular">{rupees(Number(p.amount_inr))}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            ) : (
              <EmptyState icon={<Wallet />} title="No payments" description="Payments recorded at registration or on a visit's Bill tab appear here." />
            )}
          </Card>

          <Card padded={false} className="overflow-hidden">
            <h2 className="border-b border-line px-5 py-3 font-semibold text-fg">{today ? "Bills made today" : `Bills for ${shortDate}`}</h2>
            {bills.length ? (
              <Table>
                <THead>
                  <tr>
                    <TH>Bill</TH>
                    <TH>Patient</TH>
                    <TH className="text-right">Total</TH>
                    <TH className="text-right">Discount</TH>
                    <TH className="text-right">Due</TH>
                  </tr>
                </THead>
                <TBody>
                  {bills.map((b) => (
                    <TR key={b.id} className={b.lab_visits?.status === "cancelled" ? "text-fg-subtle line-through" : undefined}>
                      <TD className="font-mono text-sm">
                        {b.bill_no}
                        <span className="block font-sans text-xs text-fg-subtle">{b.lab_visits?.lab_no}</span>
                      </TD>
                      <TD className="text-sm">
                        {b.lab_visits?.patient_name}
                        {b.bill_to === "account" ? <span className="block text-xs text-fg-subtle">On account: {b.account_name}</span> : null}
                      </TD>
                      <TD className="text-right tabular">{rupees(Number(b.total_inr))}</TD>
                      <TD className="text-right tabular text-sm">
                        {Number(b.discount_inr) ? rupees(Number(b.discount_inr)) : ""}
                        {b.discount_note ? <span className="block text-xs text-fg-subtle">{b.discount_note}</span> : null}
                      </TD>
                      <TD className={`text-right tabular ${(balances[b.id] ?? 0) > 0 ? "font-semibold text-danger" : "text-fg-subtle"}`}>{balances[b.id] == null ? "—" : rupees(Math.max(0, balances[b.id]))}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            ) : (
              <p className="px-5 py-6 text-sm text-fg-subtle">No bills on this day.</p>
            )}
          </Card>
          <p className="hidden text-xs print:block">Closed by: ____________________ &nbsp;&nbsp; Checked by: ____________________</p>
        </div>
      )}
    </div>
  );
}

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <Card>
      <p className="text-sm text-fg-subtle">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular text-fg">{value}</p>
      {sub ? <p className="mt-1 text-xs text-fg-subtle">{sub}</p> : null}
    </Card>
  );
}
