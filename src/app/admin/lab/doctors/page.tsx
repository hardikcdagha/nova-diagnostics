"use client";

/**
 * Doctors: every referring doctor in one list, with their usual cut, the selected
 * period’s orders and cut, and what Nova owes them now. Click a doctor to
 * open their page (/admin/lab/doctors/view/?id=…), where everything about
 * them is managed: details, cut, orders, payments and statements.
 *
 * /admin/lab/doctors/?doctor=<id> (old links) opens that doctor's page.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronRight, Download, Plus, Search, Stethoscope } from "lucide-react";
import { Alert, Badge, Button, Card, EmptyState, Skeleton, Table, TBody, TD, TH, THead, TR } from "@/components/ds";
import { DoctorDrawer } from "@/components/lab/DoctorDrawer";
import { doctorPeriod, loadDoctorMoney, type DoctorMoney } from "@/lib/lab/doctorMoney";
import { rupees } from "@/lib/lab/logic";
import { PeriodPicker, initialPeriod } from "@/components/lab/PeriodPicker";
import { formatDayRange } from "@/lib/format";
import { openPage } from "@/lib/lab/openPage";

const viewHref = (id: string) => `/admin/lab/doctors/view/?id=${encodeURIComponent(id)}`;

export default function DoctorsPage() {
  const router = useRouter();
  const [money, setMoney] = useState<DoctorMoney | null>(null);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);

  // Old links (?doctor=<id>, from Referring doctors and Doctor statements) go to that doctor's page.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("doctor");
    if (id) router.replace(viewHref(id));
  }, [router]);

  const load = useCallback(async () => {
    const r = await loadDoctorMoney();
    if (r.error) {
      setError(r.error);
      return;
    }
    setError("");
    setMoney(r.data);
  }, []);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  const [period, setPeriod] = useState(() => initialPeriod("month"));
  const [onlyDue, setOnlyDue] = useState(false);
  const { from, to } = period;
  const dates = formatDayRange(from, to);
  const ready = money != null;
  const reliable = ready && !money.ratesError && !money.setupNeeded;
  const rows = useMemo(() => {
    if (!money) return [];
    return money.doctors.map((doctor) => ({
      doctor,
      figures: doctorPeriod(doctor.id, money, from, to),
      different: money.ownCuts.get(doctor.id)?.size ?? 0,
    }));
  }, [money, from, to]);

  const s = q.trim().toLowerCase();
  const list = rows
    .filter(({ doctor: d, figures }) => (!onlyDue || figures.owedNow > 0) &&
      (!s || [d.name, d.clinic, d.mobile, d.email, d.qualification].some((v) => v?.toLowerCase().includes(s))))
    .sort((a, b) => Number(b.doctor.is_active) - Number(a.doctor.is_active) || a.doctor.name.localeCompare(b.doctor.name));
  // One doctor's advance must never reduce what another doctor is owed.
  const owed = list.reduce((n, r) => n + Math.max(0, r.figures.owedNow), 0);
  const owedCount = list.filter((r) => r.figures.owedNow > 0).length;
  const href = (id: string) => viewHref(id) + "&" + new URLSearchParams(period).toString();
  const download = () => {
    const lines = [
      ["Doctor", "Clinic", "Usual cut %", "From", "To", "Orders", "Billed (INR)", "Opening (INR)", "Earned (INR)", "Paid (INR)", "Closing (INR)", "Current balance (INR)"],
      ...list.map(({ doctor, figures: m }) => [doctor.name, doctor.clinic ?? "", doctor.referral_pct ?? "", from, to, m.orders.length, m.billed, m.carried, m.earned, m.paid, m.due, m.owedNow]),
    ];
    const text = lines.map((l) => l.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `nova-doctors-${from}-to-${to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-fg">Doctors</h1>
          <p className="mt-1 text-sm text-fg-subtle">Open a doctor to review orders, record a payment or print a statement.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" icon={<Download />} onClick={download} disabled={!reliable || !list.length}>
            CSV
          </Button>
          <Button icon={<Plus />} onClick={() => setAdding(true)} disabled={!ready}>
            New doctor
          </Button>
        </div>
      </div>

      {error ? <Alert tone="danger">{error} Reload the page to try again.</Alert> : null}
      {money?.ratesError ? (
        <Alert tone="danger" title="Doctors' test cuts didn't load">
          Cuts and amounts owed below may be wrong. Reload the page to try again.
        </Alert>
      ) : null}

      {money?.setupNeeded && <Alert tone="warning">Payment records are unavailable. Balances are hidden.</Alert>}
      <PeriodPicker value={period} onChange={setPeriod} />
      <dl className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {[
          { label: "Orders", value: String(list.reduce((n, r) => n + r.figures.orders.length, 0)), hint: dates },
          { label: "Earned by doctors", value: reliable ? rupees(list.reduce((n, r) => n + r.figures.earned, 0)) : "—", hint: "Referral fees in period" },
          { label: "Paid to doctors", value: reliable ? rupees(list.reduce((n, r) => n + r.figures.paid, 0)) : "—", hint: "Payments in period" },
          { label: "Owed now", value: reliable ? rupees(owed) : "—", hint: reliable ? `All dates · ${owedCount} doctor${owedCount === 1 ? "" : "s"}` : "Unavailable", strong: true },
        ].map((t) => (
          <Card key={t.label} className={t.strong ? "doctor-balance" : undefined}>
            <dt className="text-sm font-medium">{t.label}</dt>
            <dd className="mt-2 text-2xl font-semibold tabular tracking-tight [overflow-wrap:anywhere]">{ready ? t.value : "—"}</dd>
            <dd className={`mt-1 text-xs ${t.strong ? "text-teal-100" : "text-fg-subtle"}`}>{t.hint}</dd>
          </Card>
        ))}
      </dl>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full sm:w-80">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" aria-hidden="true" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="Search doctors"
            placeholder="Search name, clinic, mobile or email"
            className="h-10 w-full rounded-md border border-line-input bg-surface pl-9 pr-3 text-sm text-fg shadow-xs outline-none placeholder:text-fg-subtle focus:border-focus focus:shadow-focus"
          />
        </div>
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" className="size-4 accent-teal-700" checked={onlyDue} disabled={!reliable} onChange={(e) => setOnlyDue(e.target.checked)} />
          Only doctors owed money
        </label>
      </div>

      <Card padded={false} className="overflow-hidden">
        {!ready ? (
          error ? (
            <p className="px-5 py-6 text-sm text-fg-subtle">Nothing to show until the doctors load.</p>
          ) : (
            <div className="p-6">
              <Skeleton className="h-40 w-full" />
            </div>
          )
        ) : rows.length === 0 ? (
          <EmptyState
            icon={<Stethoscope />}
            title="No doctors yet"
            description="Add the doctors who send patients. They appear in Referred by on New order and on reports."
            action={
              <Button icon={<Plus />} onClick={() => setAdding(true)}>
                Add the first doctor
              </Button>
            }
          />
        ) : list.length === 0 ? (
          <p className="px-5 py-6 text-sm text-fg-subtle">No matching doctors. Try another name or clear the filter.</p>
        ) : (
          <>
            <div className="border-b border-line px-4 py-3 text-sm text-fg-muted">
              {list.length} of {rows.length} doctors · {dates} {s || onlyDue ? "· Totals reflect this list" : ""}
            </div>
            <Table className="doctor-table">
              <THead>
                <tr>
                  <TH>Doctor</TH>
                  <TH>Usual cut</TH>
                  <TH className="text-right">Orders</TH>
                  <TH className="text-right">Earned</TH>
                  <TH className="text-right">Paid</TH>
                  <TH className="text-right">Owed now</TH>
                  <TH className="w-10">
                    <span className="sr-only">Open</span>
                  </TH>
                </tr>
              </THead>
              <TBody>
                {list.map(({ doctor: d, figures: m, different }) => (
                  <TR key={d.id} interactive onClick={() => openPage(href(d.id))}>
                    <TD>
                      <a href={href(d.id)} onClick={(e) => e.stopPropagation()} className="font-semibold text-fg hover:text-accent">{d.name}</a>
                      {!d.is_active ? <Badge className="ml-2">Inactive</Badge> : null}
                      {d.clinic || d.mobile ? <span className="block text-xs text-fg-subtle">{[d.clinic, d.mobile].filter(Boolean).join(" · ")}</span> : null}
                    </TD>
                    <TD data-label="Usual cut" className="text-sm">
                      {d.referral_pct != null ? <span className="tabular">{Number(d.referral_pct)}%</span> : <Badge tone="warning">Not set</Badge>}
                      {different ? <span className="block text-xs text-fg-subtle">{different} test{different === 1 ? "" : "s"} different</span> : null}
                    </TD>
                    <TD data-label="Orders" className="text-right tabular">{m.orders.length}</TD>
                    <TD data-label="Earned" className="text-right tabular">{reliable ? rupees(m.earned) : "—"}</TD>
                    <TD data-label="Paid" className="text-right tabular">{reliable ? rupees(m.paid) : "—"}</TD>
                    <TD data-label="Owed now" className={`text-right tabular font-semibold ${m.owedNow > 0 ? "text-fg" : m.owedNow < 0 ? "text-success" : "text-fg-muted"}`}>
                      {!reliable ? "—" : m.owedNow > 0 ? rupees(m.owedNow) : m.owedNow < 0 ? `${rupees(-m.owedNow)} ahead` : <Badge tone="success">Settled</Badge>}
                    </TD>
                    <TD className="text-right text-fg-subtle">
                      <ChevronRight className="ml-auto size-4" aria-hidden="true" />
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </>
        )}
      </Card>

      {adding ? (
        <DoctorDrawer
          value="new"
          onClose={() => setAdding(false)}
          onSaved={async (saved) => {
            if (saved) openPage(viewHref(saved.id));
            else await load();
          }}
        />
      ) : null}
    </div>
  );
}
