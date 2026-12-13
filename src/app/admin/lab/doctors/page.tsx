"use client";

/**
 * Doctors: every referring doctor in one list, with their usual cut, this
 * month's orders and cut, and what Nova owes them now. Click a doctor to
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
import { doctorPeriod, loadDoctorMoney, monthEnd, type DoctorMoney } from "@/lib/lab/doctorMoney";
import { rupees } from "@/lib/lab/logic";
import { todayIST } from "@/lib/staff";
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

  const month = todayIST().slice(0, 7);
  const monthName = new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-IN", { month: "long", timeZone: "UTC" });
  const rows = useMemo(() => {
    if (!money) return [];
    return money.doctors.map((d) => ({ doctor: d, month: doctorPeriod(d.id, money, `${month}-01`, monthEnd(month)), different: money.ownCuts.get(d.id)?.size ?? 0 }));
  }, [money, month]);

  const s = q.trim().toLowerCase();
  const list = rows
    .filter(({ doctor: d }) => !s || [d.name, d.clinic, d.mobile, d.email, d.qualification].some((v) => v?.toLowerCase().includes(s)))
    .sort((a, b) => Number(b.doctor.is_active) - Number(a.doctor.is_active) || a.doctor.name.localeCompare(b.doctor.name));
  const owed = rows.reduce((n, r) => n + Math.max(0, r.month.owedNow), 0);
  const cutThisMonth = rows.reduce((n, r) => n + r.month.earned, 0);
  const ordersThisMonth = rows.reduce((n, r) => n + r.month.orders.length, 0);
  const ready = money != null;

  const download = () => {
    const lines = [
      ["Doctor", "Clinic", "Usual cut %", `Orders in ${monthName}`, `Billed in ${monthName} (INR)`, `Cut in ${monthName} (INR)`, "Owed now (INR)"],
      ...list.map((r) => [r.doctor.name, r.doctor.clinic ?? "", r.doctor.referral_pct ?? "", r.month.orders.length, r.month.billed, r.month.earned, r.month.owedNow]),
    ];
    const text = lines.map((l) => l.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `nova-doctors-${month}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-fg">Doctors</h1>
          <p className="mt-1 text-sm text-fg-subtle">Doctors who send patients to Nova. Click a doctor to see their orders, change their cut, record a payment or print their statement.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" icon={<Download />} onClick={download} disabled={!ready || !list.length || money?.ratesError}>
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

      <dl className="grid gap-3 sm:grid-cols-3">
        {[
          { label: `Orders from doctors in ${monthName}`, value: ready ? String(ordersThisMonth) : "…" },
          { label: `Doctors' cut in ${monthName}`, value: ready ? rupees(cutThisMonth) : "…" },
          { label: "Owed to doctors now", value: ready ? rupees(owed) : "…", strong: owed > 0 },
        ].map((t) => (
          <Card key={t.label} className="py-4">
            <dt className="text-xs text-fg-subtle">{t.label}</dt>
            <dd className={`mt-1 text-2xl font-semibold tabular ${t.strong ? "text-danger" : "text-fg"}`}>{t.value}</dd>
          </Card>
        ))}
      </dl>

      <div className="relative sm:w-80">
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
          <p className="px-5 py-6 text-sm text-fg-subtle">No doctor matches “{q}”.</p>
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>Doctor</TH>
                <TH>Cut</TH>
                <TH className="text-right">Orders in {monthName}</TH>
                <TH className="text-right">Cut in {monthName}</TH>
                <TH className="text-right">Owed now</TH>
                <TH className="w-10">
                  <span className="sr-only">Open</span>
                </TH>
              </tr>
            </THead>
            <TBody>
              {list.map(({ doctor: d, month: m, different }) => (
                <TR key={d.id} interactive onClick={() => openPage(viewHref(d.id))}>
                  <TD>
                    <span className="font-medium text-fg">{d.name}</span>
                    {!d.is_active ? <Badge className="ml-2">Inactive</Badge> : null}
                    {d.clinic || d.mobile ? <span className="block text-xs text-fg-subtle">{[d.clinic, d.mobile].filter(Boolean).join(" · ")}</span> : null}
                  </TD>
                  <TD className="text-sm">
                    {d.referral_pct != null ? <span className="tabular">{Number(d.referral_pct)}%</span> : <Badge tone="warning">Not set</Badge>}
                    {different ? <span className="block text-xs text-fg-subtle">{different} test{different === 1 ? "" : "s"} different</span> : null}
                  </TD>
                  <TD className="text-right tabular">{m.orders.length || "-"}</TD>
                  <TD className="text-right tabular">{m.earned ? rupees(m.earned) : "-"}</TD>
                  <TD className={`text-right tabular font-semibold ${m.owedNow > 0 ? "text-danger" : m.owedNow < 0 ? "text-success" : "text-fg-muted"}`}>
                    {m.owedNow > 0 ? rupees(m.owedNow) : m.owedNow < 0 ? `${rupees(-m.owedNow)} ahead` : "-"}
                  </TD>
                  <TD className="text-right text-fg-subtle">
                    <ChevronRight className="ml-auto size-4" aria-hidden="true" />
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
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
