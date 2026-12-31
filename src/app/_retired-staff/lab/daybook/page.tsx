"use client";

import { formatDayRange, formatDateTimeIST, indiaWindow } from "@/lib/format";
import { useCallback, useEffect, useRef, useMemo, useState } from "react";
import Link from "next/link";
import { Printer, RefreshCw, Wallet } from "lucide-react";
import { Alert, Button, Card, EmptyState, Skeleton, Table, TBody, TD, TH, THead, TR } from "@/components/ds";
import { explain, LabError } from "@/lib/lab/api";
import { rupees } from "@/lib/lab/logic";
import { PAYMENT_MODES } from "@/lib/lab/types";
import { staffSupabase } from "@/lib/supabase/staffClient";
import { PeriodPicker, initialPeriod } from "@/components/lab/PeriodPicker";
import { financePages, financeTotals } from "@/lib/lab/finance";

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

export default function FinancePage() {
  const [period, setPeriod] = useState(() => initialPeriod("day"));
  const { from, to } = period;
  const { start, end } = indiaWindow(from, to);
  const single = from === to;
  const label = formatDayRange(from, to);
  const [loaded, setLoaded] = useState("");
  const key = from + "/" + to;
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
      const [payments, billRows] = await Promise.all([
        financePages<Pay>((first, last) => staffSupabase
          .from("lab_payments")
          .select("id, amount_inr, mode, reference, received_at, lab_invoices(bill_no, created_at, visit_id, lab_visits(id, lab_no, patient_name))", { count: "exact" })
          .gte("received_at", start).lt("received_at", end)
          .order("received_at").order("id").range(first, last)),
        financePages<Bill>((first, last) => staffSupabase
          .from("lab_invoices")
          .select("id, bill_no, subtotal_inr, discount_inr, total_inr, bill_to, account_name, discount_note, created_at, lab_visits(id, lab_no, patient_name, status)", { count: "exact" })
          .gte("created_at", start).lt("created_at", end)
          .order("created_at").order("id").range(first, last)),
      ]);
      if (id !== request.current) return;
      const amounts: Record<string, number> = {};
      for (let i = 0; i < billRows.length; i += 100) {
        const ids = billRows.slice(i, i + 100).map((x) => x.id);
        const bal = await staffSupabase.from("lab_invoice_balances").select("invoice_id, balance_inr").in("invoice_id", ids);
        if (id !== request.current) return;
        if (bal.error) throw new LabError(explain(bal.error, "Couldn’t load balances."));
        for (const row of bal.data ?? []) {
          if (row.balance_inr != null && Number.isFinite(Number(row.balance_inr))) amounts[row.invoice_id] = Number(row.balance_inr);
        }
      }
      setLoaded(key);
      setBalances(amounts);
      setPays(payments);
      setBills(billRows);
    } catch (e) {
      if (id !== request.current) return;
      setError(e instanceof Error ? e.message : "Couldn't load finance records.");
    } finally {
      if (id === request.current) setLoading(false);
    }
  }, [start, end, key]);
  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  const pending = loading || loaded !== key;
  const sum = useMemo(() => financeTotals(pays, bills, balances, start), [pays, bills, balances, start]);

  const print = () => {
    document.body.classList.add("print-receipt");
    window.print();
    window.setTimeout(() => document.body.classList.remove("print-receipt"), 500);
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-fg">Finance</h1>
          <p className="mt-1 text-sm text-fg-subtle">{label} · India time (IST)</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" icon={<RefreshCw />} loading={loading} onClick={() => void load()}>
            Refresh
          </Button>
          <Button size="sm" icon={<Printer />} onClick={print} disabled={pending || !!error}>
            Print
          </Button>
        </div>
      </div>

      <PeriodPicker value={period} onChange={setPeriod} />

      {error ? <Alert tone="danger">{error}</Alert> : null}

      {error ? null : pending ? (
        <Skeleton className="h-80 w-full" />
      ) : (
        <div id="print-area" className="flex flex-col gap-6 print:gap-3 print:bg-white print:p-4 print:text-black">
          <h2 className="hidden text-lg font-bold print:block">Nova Diagnostics · Finance · {label} (IST)</h2>

          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4 print:grid-cols-2">
            <Tile label="Net received" value={rupees(sum.net)} sub={`${rupees(sum.received)} received − ${rupees(sum.refunds)} refunded`} />
            <Tile label="Billed after discounts" value={rupees(sum.billed)} sub={`${sum.count} bill${sum.count === 1 ? "" : "s"} · ${rupees(sum.discount)} discount`} />
            <Tile label="Still due now" value={sum.due == null ? "Unavailable" : rupees(sum.due)} sub="On bills issued in this period" />
            <Tile label="Older dues collected" value={rupees(sum.oldDues)} sub="Included in net received" />
          </div>
          {sum.refundDue == null ? <Alert tone="warning">Some balances are missing. Refresh before reconciling.</Alert>
            : sum.refundDue > 0 ? <Alert tone="warning">{rupees(sum.refundDue)} still to refund on these bills.</Alert> : null}
          {sum.onAccount > 0 && <p className="text-sm text-fg-muted">{rupees(sum.onAccount)} of the billed amount was on account.</p>}

          <Card>
            <h2 className="font-semibold text-fg">Net by payment mode</h2>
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
              <p className="mt-2 text-sm text-fg-subtle">No payments in this period.</p>
            )}
            <p className="mt-3 text-sm text-fg-muted">
              {single ? "Cash to count in the drawer" : "Net cash for this period"} · <b className="text-fg">{rupees(sum.byMode.cash ?? 0)}</b>
            </p>
          </Card>

          <Card padded={false} className="overflow-hidden">
            <h2 className="border-b border-line px-5 py-3 font-semibold text-fg">Payments</h2>
            {pays.length ? (
              <Table className="finance-payments">
                <THead>
                  <tr>
                    <TH>{single ? "Time" : "Date and time"}</TH>
                    <TH>Bill</TH>
                    <TH>Patient</TH>
                    <TH>Mode</TH>
                    <TH className="text-right">Amount</TH>
                  </tr>
                </THead>
                <TBody>
                  {pays.map((p) => (
                    <TR key={p.id}>
                      <TD className="text-sm">{single ? time(p.received_at) : formatDateTimeIST(p.received_at)}</TD>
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
                      <TD className="text-right tabular font-medium">{Number(p.amount_inr) < 0 ? "−" : ""}{rupees(Math.abs(Number(p.amount_inr)))}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            ) : (
              <EmptyState icon={<Wallet />} title="No payments" description="Payments recorded at registration or on a visit's Bill tab appear here." />
            )}
          </Card>

          <Card padded={false} className="overflow-hidden">
            <h2 className="border-b border-line px-5 py-3 font-semibold text-fg">Bills · {label}</h2>
            {bills.length ? (
              <Table className="finance-bills">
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
                        {!single && <span className="block font-sans text-xs text-fg-subtle">{formatDateTimeIST(b.created_at)}</span>}
                        <span className="block font-sans text-xs text-fg-subtle">{b.lab_visits?.lab_no}</span>
                      </TD>
                      <TD className="text-sm">
                        {b.lab_visits?.patient_name}
                        {b.bill_to === "account" ? <span className="block text-xs text-fg-subtle">On account: {b.account_name}</span> : null}
                      </TD>
                      <TD data-label="Total" className="text-right tabular">{rupees(Number(b.total_inr))}</TD>
                      <TD data-label="Discount" className="text-right tabular text-sm">
                        {Number(b.discount_inr) ? rupees(Number(b.discount_inr)) : "—"}
                        {b.discount_note ? <span className="block text-xs text-fg-subtle">{b.discount_note}</span> : null}
                      </TD>
                      <TD data-label="Due" className={`text-right tabular ${(balances[b.id] ?? 0) > 0 ? "font-semibold text-danger" : "text-fg-subtle"}`}>{balances[b.id] == null ? "—" : balances[b.id] < 0 ? `Refund ${rupees(-balances[b.id])}` : rupees(balances[b.id])}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            ) : (
              <p className="px-5 py-6 text-sm text-fg-subtle">No bills in this period.</p>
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
    <Card className="finance-tile flex flex-col gap-1 [overflow-wrap:anywhere]">
      <p className="text-sm font-medium text-fg-muted">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular text-fg">{value}</p>
      {sub ? <p className="mt-1 text-xs text-fg-subtle">{sub}</p> : null}
    </Card>
  );
}
