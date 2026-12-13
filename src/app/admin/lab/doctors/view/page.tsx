"use client";

/**
 * One referring doctor (/admin/lab/doctors/view/?id=…): everything about
 * them in one place. At the top, what Nova owes them now (with Record
 * payment) and their cut (usual % and any tests with a different %). Below,
 * their orders for any month or dates, laid out like the lab's EzyReports
 * statement (TC, CON, ADV, BAL, PRO), with the statement PDF, then every
 * payment made to them. Staff can change the cut on a single order when it
 * was agreed differently.
 */

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, Download, FileText, HandCoins, Pencil, Percent, Printer, Stethoscope, Trash2 } from "lucide-react";
import { Alert, Badge, Button, Card, EmptyState, Input, Skeleton, Table, TBody, TD, TH, THead, TR, useFeedback } from "@/components/ds";
import { useStaff } from "@/components/admin/AdminLayoutShell";
import { DoctorDrawer } from "@/components/lab/DoctorDrawer";
import { DoctorPaymentForm } from "@/components/lab/DoctorPaymentForm";
import { explain } from "@/lib/lab/api";
import { buildDoctorStatementPdf } from "@/lib/lab/doctorStatementPdf";
import { conOf, cutOf, day, doctorPeriod, grossOf, invOf, loadDoctorMoney, loadPaidOnBills, modeLabel, monthEnd, netOf, periodWords, testsOf, type DoctorMoney, type Order, type Payout } from "@/lib/lab/doctorMoney";
import { rupees } from "@/lib/lab/logic";
import { staffSupabase as db } from "@/lib/supabase/staffClient";
import { todayIST } from "@/lib/staff";

export default function DoctorPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full" />}>
      <DoctorView />
    </Suspense>
  );
}

function DoctorView() {
  const id = useSearchParams().get("id") ?? "";
  const { canEdit } = useStaff();
  const { toast, confirm } = useFeedback();
  const [money, setMoney] = useState<DoctorMoney | null>(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<"details" | "cut" | null>(null);
  const [paying, setPaying] = useState(false);
  // The statement covers From to To (both included). Picking a month sets the whole month.
  const [range, setRange] = useState(() => {
    const m = todayIST().slice(0, 7);
    return { from: `${m}-01`, to: monthEnd(m) };
  });
  const { from, to } = range;
  const key = `${from}..${to}`;
  const words = periodWords(from, to);
  // What patients have paid on each bill, for the dates it was loaded for.
  const [paidOnBills, setPaidOnBills] = useState<{ key: string; paid: Record<string, number> } | null>(null);
  const loadSeq = useRef(0);
  const billSeq = useRef(0);

  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    const r = await loadDoctorMoney(id);
    if (seq !== loadSeq.current) return;
    if (r.error) return setError(r.error);
    setError("");
    setMoney(r.data);
  }, [id]);

  useEffect(() => {
    if (id) void Promise.resolve().then(load);
  }, [id, load]);

  const doctor = money?.doctors.find((d) => d.id === id) ?? null;
  const period = useMemo(() => (money && doctor ? doctorPeriod(doctor.id, money, from, to) : null), [money, doctor, from, to]);

  // Bill balances (ADV, BAL) for the orders in these dates.
  useEffect(() => {
    if (!period) return;
    const seq = ++billSeq.current;
    const ids = period.orders.map((o) => invOf(o)?.id).filter(Boolean) as string[];
    void loadPaidOnBills(ids).then((r) => {
      if (seq !== billSeq.current) return;
      if (r.error) setError(r.error);
      else setPaidOnBills({ key, paid: r.paid });
    });
  }, [period, key]);

  const ready = Boolean(period && paidOnBills?.key === key);
  const blocked = !money || money.ratesError;
  const paidOf = (o: Order) => (paidOnBills?.key === key ? paidOnBills.paid[invOf(o)?.id ?? ""] : undefined) ?? 0;
  const cut = (o: Order) => (money ? cutOf(o, money) : { fee: 0, auto: true });

  const pickMonth = (m: string) => {
    const mm = m || todayIST().slice(0, 7);
    setRange({ from: `${mm}-01`, to: monthEnd(mm) });
  };
  const pickFrom = (d: string) => d && setRange((r) => ({ from: d, to: d > r.to ? d : r.to }));
  const pickTo = (d: string) => d && setRange((r) => ({ from: d < r.from ? d : r.from, to: d }));

  const setFee = async (o: Order, value: string) => {
    const v = value.trim() === "" ? null : Math.max(0, Number(value) || 0);
    const res = await db.from("lab_visits").update({ referral_fee_inr: v }).eq("id", o.id);
    if (res.error) return toast({ tone: "danger", title: "Couldn't change the cut", description: explain(res.error, "Please try again.") });
    setMoney((m) => (m ? { ...m, orders: m.orders.map((x) => (x.id === o.id ? { ...x, referral_fee_inr: v } : x)) } : m));
  };

  const removePayment = async (p: Payout) => {
    if (!doctor) return;
    const ok = await confirm({ title: `Remove this ${rupees(Number(p.amount_inr))} payment?`, description: `Paid to ${doctor.name} on ${day(p.paid_on)}. Only remove it if it was entered by mistake.`, confirmLabel: "Remove payment", tone: "danger" });
    if (!ok) return;
    const res = await db.from("lab_doctor_payouts").delete().eq("id", p.id);
    if (res.error) return toast({ tone: "danger", title: "Couldn't remove", description: explain(res.error, "Please try again.") });
    setMoney((m) => (m ? { ...m, payouts: m.payouts.filter((x) => x.id !== p.id) } : m));
  };

  // How the cut is worked out, in words, for the statement and under the orders.
  const cutParts = useMemo(() => {
    if (!money || !doctor || !period) return { parts: [] as Array<[string, number]>, typedCount: 0, typedSum: 0 };
    const pct = doctor.referral_pct != null ? Number(doctor.referral_pct) : null;
    const mine = money.ownCuts.get(doctor.id);
    const base = new Map<string, number>();
    let typedCount = 0;
    let typedSum = 0;
    for (const o of period.orders) {
      if (o.referral_fee_inr != null) {
        typedCount += 1;
        typedSum += Number(o.referral_fee_inr);
        continue;
      }
      const factor = grossOf(o) > 0 ? Math.min(1, Math.max(0, netOf(o) / grossOf(o))) : 1;
      for (const t of testsOf(o)) {
        const forDoctor = mine?.get(t.test_id);
        const own = money.testPct.get(t.test_id);
        const name = money.testNames.get(t.test_id) ?? t.test_name;
        const k = forDoctor != null ? `${name} at ${forDoctor}%` : own != null ? `${name} at its own ${own}%` : pct != null ? `${pct}%` : "No % (not counted)";
        base.set(k, (base.get(k) ?? 0) + Number(t.price_inr) * factor);
      }
    }
    const parts = [...base.entries()].sort((a, b) => (a[0] === `${pct}%` ? -1 : b[0] === `${pct}%` ? 1 : b[1] - a[1]));
    return { parts, typedCount, typedSum };
  }, [money, doctor, period]);

  const statementPdf = async (letterhead: boolean) => {
    if (!money || !doctor || !period) return;
    const win = window.open("", "_blank");
    try {
      const pct = doctor.referral_pct != null ? Number(doctor.referral_pct) : null;
      const own = cutParts.parts.map(([k]) => k).filter((k) => k.includes(" at "));
      const basis = `Cut: ${pct != null ? `${pct}% of each test` : "only tests with their own %"} after concession${own.length ? `; ${own.join(", ")}` : ""}${cutParts.typedCount ? "; some cuts agreed per order" : ""}.`;
      const bytes = await buildDoctorStatementPdf({
        doctor,
        from,
        to,
        rows: period.orders.map((o) => ({ lab_no: o.lab_no, date: o.visit_date, patient: o.patient_name, tests: testsOf(o).map((t) => t.test_name).join(", "), tc: grossOf(o), con: conOf(o), adv: paidOf(o), bal: Math.max(0, netOf(o) - paidOf(o)), pro: cut(o).fee })),
        carried: period.carried,
        payments: period.payments.map((p) => ({ date: p.paid_on, mode: modeLabel(p.mode), reference: p.reference, amount: Number(p.amount_inr) })),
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

  const download = () => {
    if (!doctor || !period) return;
    const lines = [
      ["Lab no.", "Date", "Patient", "Tests", "TC (INR)", "CON (INR)", "ADV (INR)", "BAL (INR)", "PRO (INR)"],
      ...period.orders.map((o) => [o.lab_no, o.visit_date, o.patient_name, testsOf(o).map((t) => t.test_name).join("; "), grossOf(o), conOf(o), paidOf(o), Math.max(0, netOf(o) - paidOf(o)), cut(o).fee]),
      [],
      ["Cut in these dates (INR)", period.earned],
      ["Owed from before (INR)", period.carried],
      ["Paid in these dates (INR)", period.paid],
      ["Balance due (INR)", period.due],
    ];
    const text = lines.map((l) => l.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `nova-${doctor.name.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}-${words.fullMonth ? from.slice(0, 7) : `${from}-to-${to}`}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!id || (money && !doctor)) {
    return (
      <div className="flex flex-col gap-6">
        <BackLink />
        <Card>
          <EmptyState icon={<Stethoscope />} title="This doctor wasn't found" description="They may have been removed. Go back to Doctors to pick another." />
        </Card>
      </div>
    );
  }

  const pct = doctor?.referral_pct != null ? Number(doctor.referral_pct) : null;
  const own = doctor && money ? [...(money.ownCuts.get(doctor.id)?.entries() ?? [])].map(([t, v]) => ({ name: money.testNames.get(t) ?? "Removed test", pct: v })).sort((a, b) => a.name.localeCompare(b.name)) : [];
  const owedNow = period?.owedNow ?? 0;

  return (
    <div className="flex flex-col gap-6">
      <BackLink />

      {!doctor ? (
        error ? (
          <Alert tone="danger">{error} Reload the page to try again.</Alert>
        ) : (
          <Skeleton className="h-96 w-full" />
        )
      ) : (
        <>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <h1 className="text-2xl font-semibold tracking-tight text-fg">
                {doctor.name}
                {doctor.qualification ? <span className="font-normal text-fg-subtle">, {doctor.qualification}</span> : null}
                {!doctor.is_active ? <Badge className="ml-2 align-middle">Inactive</Badge> : null}
              </h1>
              <p className="mt-1 text-sm text-fg-subtle">
                {[doctor.clinic, doctor.mobile, doctor.email, doctor.lab_prefix ? `Lab numbers ${doctor.lab_prefix}-00001…` : null].filter(Boolean).join(" · ") || "No contact details yet."}
              </p>
            </div>
            {canEdit ? (
              <Button variant="secondary" icon={<Pencil />} onClick={() => setEditing("details")}>
                Edit details
              </Button>
            ) : null}
          </div>

          {error ? <Alert tone="danger">{error} Reload the page to try again.</Alert> : null}
          {money?.ratesError ? (
            <Alert tone="danger" title="This doctor's test cuts didn't load">
              Cuts below may be wrong, so payments and statements are paused. Reload the page to try again.
            </Alert>
          ) : null}
          {money?.setupNeeded ? (
            <Alert tone="warning" title="One database update needed">
              Cuts are worked out from the doctor&apos;s %, but payments can&apos;t be recorded and cuts can&apos;t be changed per order until the referral-fee update is applied.
            </Alert>
          ) : null}

          <div className="grid items-start gap-4 md:grid-cols-2">
            {paying && canEdit ? (
              <DoctorPaymentForm
                doctor={doctor}
                due={owedNow}
                onCancel={() => setPaying(false)}
                onSaved={async () => {
                  setPaying(false);
                  await load();
                }}
              />
            ) : (
              <Card>
                <p className="text-sm text-fg-muted">Owed to {doctor.name} now</p>
                <p className={`mt-1 text-3xl font-semibold tabular ${owedNow > 0 ? "text-danger" : owedNow < 0 ? "text-success" : "text-fg"}`}>
                  {!money ? "…" : owedNow > 0 ? rupees(owedNow) : owedNow < 0 ? `${rupees(-owedNow)} paid ahead` : "Nothing owed"}
                </p>
                <p className="mt-1 text-xs text-fg-subtle">Their cut on every order so far, less every payment made to them.</p>
                {canEdit ? (
                  <Button className="mt-4" block icon={<HandCoins />} disabled={blocked || money?.setupNeeded} onClick={() => setPaying(true)}>
                    Record payment
                  </Button>
                ) : null}
              </Card>
            )}

            <Card>
              <div className="flex items-start justify-between gap-3">
                <p className="text-sm text-fg-muted">Their cut</p>
                {canEdit ? (
                  <Button size="sm" variant="secondary" icon={<Percent />} onClick={() => setEditing("cut")}>
                    Change cut
                  </Button>
                ) : null}
              </div>
              {pct != null ? (
                <>
                  <p className="mt-1 text-3xl font-semibold tabular text-fg">{pct}%</p>
                  <p className="mt-1 text-xs text-fg-subtle">Of every test, after any concession.</p>
                </>
              ) : (
                <>
                  <p className="mt-1">
                    <Badge tone="warning">No usual cut set</Badge>
                  </p>
                  <p className="mt-2 text-xs text-fg-subtle">Only tests with their own % count towards this doctor&apos;s cut. Set a usual % so every order is worked out.</p>
                </>
              )}
              {own.length ? (
                <div className="mt-3 border-t border-line pt-3">
                  <p className="text-xs font-medium text-fg-muted">Different for these tests</p>
                  <ul className="mt-1 flex flex-wrap gap-1.5">
                    {own.map((x) => (
                      <li key={x.name} className="rounded-md bg-surface-muted px-2 py-0.5 text-xs text-fg">
                        {x.name} <span className="font-semibold tabular">{x.pct}%</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </Card>
          </div>

          <Card padded={false} className="overflow-hidden">
            <div className="flex flex-col gap-4 border-b border-line px-5 py-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-semibold text-fg">Orders and statement</h2>
                  <p className="text-xs text-fg-subtle">Orders {doctor.name} sent {words.fullMonth ? `in ${words.text}` : from === to ? `on ${words.text}` : `from ${day(from)} to ${day(to)}`}.</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="secondary" icon={<Printer />} disabled={!ready || blocked} onClick={() => void statementPdf(true)}>
                    Statement PDF
                  </Button>
                  <Button size="sm" variant="ghost" icon={<FileText />} disabled={!ready || blocked} onClick={() => void statementPdf(false)}>
                    Without letterhead
                  </Button>
                  <Button size="sm" variant="ghost" icon={<Download />} disabled={!ready || blocked} onClick={download}>
                    CSV
                  </Button>
                </div>
              </div>
              <div className="flex flex-wrap items-end gap-3">
                <label className="flex flex-col gap-1 text-xs font-medium text-fg-subtle">
                  Month
                  <Input type="month" value={words.fullMonth ? from.slice(0, 7) : ""} max={todayIST().slice(0, 7)} onChange={(e) => pickMonth(e.target.value)} className="w-44" />
                </label>
                <label className="flex flex-col gap-1 text-xs font-medium text-fg-subtle">
                  From
                  <Input type="date" value={from} max={todayIST()} onChange={(e) => pickFrom(e.target.value)} className="w-40" />
                </label>
                <label className="flex flex-col gap-1 text-xs font-medium text-fg-subtle">
                  To
                  <Input type="date" value={to} min={from} onChange={(e) => pickTo(e.target.value)} className="w-40" />
                </label>
              </div>
            </div>

            {period ? (
              <dl className="grid grid-cols-2 gap-x-6 gap-y-3 border-b border-line px-5 py-4 sm:grid-cols-3 lg:grid-cols-6">
                {[
                  { label: "Orders", value: String(period.orders.length) },
                  { label: "Billed", value: rupees(period.billed) },
                  { label: `Cut for ${words.short}`, value: rupees(period.earned) },
                  { label: "Owed from before", value: period.carried < 0 ? `- ${rupees(-period.carried)}` : rupees(period.carried) },
                  { label: `Paid ${words.inPeriod}`, value: rupees(period.paid) },
                  { label: `Balance on ${day(to)}`, value: period.due < 0 ? `${rupees(-period.due)} ahead` : rupees(period.due), strong: true },
                ].map((t) => (
                  <div key={t.label}>
                    <dt className="text-xs text-fg-subtle">{t.label}</dt>
                    <dd className={`mt-0.5 tabular ${t.strong ? "text-lg font-semibold text-fg" : "text-base font-medium text-fg"}`}>{t.value}</dd>
                  </div>
                ))}
              </dl>
            ) : null}

            {!ready ? (
              <div className="p-6">
                <Skeleton className="h-32 w-full" />
              </div>
            ) : period && period.orders.length ? (
              <>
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
                        <TH className="text-right" title="Paid by patient">ADV</TH>
                        <TH className="text-right" title="Balance with patient">BAL</TH>
                        <TH className="text-right" title="Doctor's cut">Cut</TH>
                      </tr>
                    </THead>
                    <TBody>
                      {period.orders.map((o) => {
                        const f = cut(o);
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
                                  {!f.auto ? <Badge tone="info">typed</Badge> : null}
                                  <input
                                    key={`${o.id}-${o.referral_fee_inr ?? "auto"}`}
                                    aria-label={`Doctor's cut for ${o.lab_no}`}
                                    inputMode="decimal"
                                    defaultValue={o.referral_fee_inr != null ? String(Number(o.referral_fee_inr)) : ""}
                                    placeholder={String(f.fee)}
                                    disabled={money?.setupNeeded}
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
                        <TD colSpan={4} className="text-sm font-semibold">
                          Total · {period.orders.length} order{period.orders.length === 1 ? "" : "s"}
                        </TD>
                        <TD className="text-right tabular text-sm font-semibold">{rupees(period.orders.reduce((n, o) => n + grossOf(o), 0))}</TD>
                        <TD className="text-right tabular text-sm font-semibold">{rupees(period.orders.reduce((n, o) => n + conOf(o), 0))}</TD>
                        <TD className="text-right tabular text-sm font-semibold">{rupees(period.orders.reduce((n, o) => n + paidOf(o), 0))}</TD>
                        <TD className="text-right tabular text-sm font-semibold">{rupees(period.orders.reduce((n, o) => n + Math.max(0, netOf(o) - paidOf(o)), 0))}</TD>
                        <TD className="text-right tabular text-sm font-semibold">{rupees(period.earned)}</TD>
                      </TR>
                    </TBody>
                  </Table>
                </div>
                <p className="border-t border-line px-5 py-3 text-xs text-fg-subtle">
                  {canEdit ? "Each cut is worked out for you. If an order was agreed differently, type its cut; clear the box to go back. " : ""}
                  {cutParts.parts.length || cutParts.typedCount
                    ? `How it adds up: ${cutParts.parts.map(([k, v]) => `${k} on ${rupees(Math.round(v))}`).join(" · ")}${cutParts.typedCount ? `${cutParts.parts.length ? " · " : ""}${cutParts.typedCount} order${cutParts.typedCount === 1 ? "" : "s"} typed by hand (${rupees(cutParts.typedSum)})` : ""}.`
                    : ""}
                </p>
              </>
            ) : (
              <p className="px-5 py-6 text-sm text-fg-subtle">No orders from {doctor.name} {words.inPeriod}.</p>
            )}
          </Card>

          <Card padded={false} className="overflow-hidden">
            <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3">
              <h2 className="font-semibold text-fg">Payments to {doctor.name}</h2>
              {canEdit && !paying ? (
                <Button size="sm" variant="secondary" icon={<HandCoins />} disabled={blocked || money?.setupNeeded} onClick={() => setPaying(true)}>
                  Record payment
                </Button>
              ) : null}
            </div>
            {money?.payouts.length ? (
              <ul className="divide-y divide-line">
                {money.payouts.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-3 px-5 py-2.5 text-sm">
                    <span className="min-w-0">
                      <span className="font-semibold tabular text-fg">{rupees(Number(p.amount_inr))}</span>
                      <span className="block text-xs text-fg-subtle">
                        {day(p.paid_on)} · {modeLabel(p.mode)}
                        {p.reference ? ` · ${p.reference}` : ""}
                        {p.note ? ` · ${p.note}` : ""}
                      </span>
                    </span>
                    {canEdit ? (
                      <button type="button" aria-label="Remove payment" onClick={() => void removePayment(p)} className="grid size-8 shrink-0 place-items-center rounded-md text-fg-subtle hover:bg-danger-soft hover:text-danger">
                        <Trash2 className="size-4" />
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-5 py-4 text-sm text-fg-subtle">No payments yet.</p>
            )}
          </Card>

          {editing ? <DoctorDrawer value={doctor} part={editing} onClose={() => setEditing(null)} onSaved={() => load()} /> : null}
        </>
      )}
    </div>
  );
}

function BackLink() {
  return (
    <Link href="/admin/lab/doctors" className="inline-flex items-center gap-1.5 self-start text-sm font-medium text-fg-muted hover:text-fg">
      <ArrowLeft className="size-4" aria-hidden="true" />
      Doctors
    </Link>
  );
}
