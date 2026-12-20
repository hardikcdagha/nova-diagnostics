"use client";

import { formatDateOnly, formatDayRange, istDay } from "@/lib/format";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Download, RefreshCw } from "lucide-react";
import { Alert, Button, Card, Input, Segmented, Skeleton, Table, TBody, TD, TH, THead, TR } from "@/components/ds";
import { explain, LabError } from "@/lib/lab/api";
import { loadInventory, stockStatus, type InvStock } from "@/lib/lab/inventory";
import { rupees } from "@/lib/lab/logic";
import { PAYMENT_MODES } from "@/lib/lab/types";
import { staffSupabase } from "@/lib/supabase/staffClient";
import { todayIST } from "@/lib/staff";

type Range = "today" | "month" | "last_month" | "year" | "custom";
type Insights = {
  visits: number;
  patients: number;
  new_patients: number;
  tests: number;
  urgent: number;
  home: number;
  published: number;
  billed: number;
  discount: number;
  collected: number;
  dues: number;
  tat_hours: number | null;
  by_day: Array<{ day: string; visits: number; collected: number }>;
  top_tests: Array<{ name: string; count: number; revenue: number }>;
  by_doctor: Array<{ name: string; visits: number; billed: number }>;
  by_mode: Record<string, number>;
  by_department: Array<{ name: string; count: number }>;
};

function rangeDates(r: Range, custom: { from: string; to: string }) {
  const today = todayIST();
  const [y, m] = today.split("-").map(Number);
  const pad = (n: number) => String(n).padStart(2, "0");
  if (r === "today") return { from: today, to: today };
  if (r === "month") return { from: `${y}-${pad(m)}-01`, to: today };
  if (r === "last_month") {
    const ly = m === 1 ? y - 1 : y;
    const lm = m === 1 ? 12 : m - 1;
    const last = new Date(Date.UTC(ly, lm, 0)).getUTCDate();
    return { from: `${ly}-${pad(lm)}-01`, to: `${ly}-${pad(lm)}-${pad(last)}` };
  }
  if (r === "year") return { from: `${y}-01-01`, to: today };
  return custom;
}

function csv(rows: Array<Array<string | number>>) {
  return rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
}

export default function InsightsPage() {
  const [range, setRange] = useState<Range>("month");
  const [custom, setCustom] = useState({ from: todayIST(), to: todayIST() });
  const [data, setData] = useState<Insights | null>(null);
  const [stock, setStock] = useState<InvStock[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const { from, to } = rangeDates(range, custom);

  const request = useRef(0);
  const load = useCallback(async () => {
    const id = ++request.current;
    setData(null);
    setLoading(true);
    setError("");
    try {
      const res = await staffSupabase.rpc("lab_insights", { p_from: from, p_to: to });
      if (res.error) throw new LabError(explain(res.error, "Couldn't load insights."));
      if (id !== request.current) return;
      setData(res.data as Insights);
      try {
        const inventory = await loadInventory();
        if (id === request.current) setStock(inventory.stock);
      } catch {
        if (id === request.current) setStock([]);
      }
    } catch (e) {
      if (id !== request.current) return;
      setError(e instanceof Error ? e.message : "Couldn't load insights.");
    } finally {
      if (id === request.current) setLoading(false);
    }
  }, [from, to]);
  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  const alerts = useMemo(() => stock.filter((s) => s.is_active).map((s) => ({ s, st: stockStatus(s) })).filter((x) => ["out", "low", "expiring"].includes(x.st.key)), [stock]);

  const download = () => {
    if (!data) return;
    const rows: Array<Array<string | number>> = [
      ["Nova Diagnostics insights", `${from} to ${to}`],
      [],
      ["Patients", data.patients],
      ["Visits", data.visits],
      ["New patients", data.new_patients],
      ["Tests", data.tests],
      ["Billed (INR)", data.billed],
      ["Discount (INR)", data.discount],
      ["Collected (INR)", data.collected],
      ["Dues (INR)", data.dues],
      [],
      ["Test", "Count", "Revenue (INR)"],
      ...data.top_tests.map((t) => [t.name, t.count, t.revenue]),
      [],
      ["Referred by", "Visits", "Billed (INR)"],
      ...data.by_doctor.map((d) => [d.name, d.visits, d.billed]),
      [],
      ["Day", "Visits", "Collected (INR)"],
      ...data.by_day.map((d) => [istDay(d.day), d.visits, d.collected]),
    ];
    const url = URL.createObjectURL(new Blob([csv(rows)], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `nova-insights-${from}-to-${to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-fg">Analytics</h1>
          <p className="mt-1 text-sm text-fg-subtle">
            Patients, tests and money for {formatDayRange(from, to)}.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" icon={<RefreshCw />} loading={loading} onClick={() => void load()}>
            Refresh
          </Button>
          <Button variant="secondary" size="sm" icon={<Download />} disabled={!data} onClick={download}>
            Download CSV
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="overflow-x-auto">
          <Segmented<Range>
            label="Period"
            value={range}
            onChange={setRange}
            options={[
              { value: "today", label: "Today" },
              { value: "month", label: "This month" },
              { value: "last_month", label: "Last month" },
              { value: "year", label: "This year" },
              { value: "custom", label: "Custom" },
            ]}
          />
        </div>
        {range === "custom" ? (
          <div className="flex flex-wrap items-center gap-2">
            <Input type="date" aria-label="From" value={custom.from} max={custom.to} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} className="w-40" />
            <span className="text-sm text-fg-subtle">to</span>
            <Input type="date" aria-label="To" value={custom.to} min={custom.from} max={todayIST()} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} className="w-40" />
          </div>
        ) : null}
      </div>

      {error ? <Alert tone="danger">{error}</Alert> : null}

      {!data ? (
        !error ? <Skeleton className="h-96 w-full" /> : null
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi label="Patients" value={data.patients.toLocaleString("en-IN")} sub={`${data.new_patients} new · ${data.visits} visits`} />
            <Kpi label="Tests done" value={data.tests.toLocaleString("en-IN")} sub={`${data.home} home collections · ${data.urgent} urgent`} />
            <Kpi label="Collected" value={rupees(data.collected)} sub={`Billed ${rupees(data.billed)} · discount ${rupees(data.discount)}`} />
            <Kpi label="Dues" value={rupees(data.dues)} sub={data.tat_hours != null ? `Avg report time ${data.tat_hours} h` : "Report time shows once reports are published"} tone={data.dues > 0 ? "warning" : undefined} />
          </div>

          {alerts.length ? (
            <Alert tone="warning" title="Stock needs attention" action={<Button href="/admin/lab/inventory" size="sm" variant="secondary">Open inventory</Button>}>
              {alerts.map((a) => `${a.s.name}: ${a.st.label.toLowerCase()}`).join(" · ")}
            </Alert>
          ) : null}

          <Card>
            <div className="flex items-baseline justify-between">
              <h2 className="font-semibold text-fg">Visits per day</h2>
              {data.by_day.length > 0 && <span className="hidden text-xs text-fg-subtle [@media(hover:hover)]:inline">Hover over a bar for details</span>}
            </div>
            <DayBars days={data.by_day} />
          </Card>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card padded={false} className="overflow-hidden">
              <div className="border-b border-line px-5 py-3">
                <h2 className="font-semibold text-fg">Tests</h2>
                <p className="text-xs text-fg-subtle">How many of each, and what they brought in</p>
              </div>
              {data.top_tests.length ? (
                <BarTable rows={data.top_tests.map((t) => ({ name: t.name, value: t.count, extra: rupees(t.revenue) }))} valueLabel="Count" extraLabel="Revenue" />
              ) : (
                <p className="px-5 py-6 text-sm text-fg-subtle">No tests in this period.</p>
              )}
            </Card>
            <Card padded={false} className="overflow-hidden">
              <div className="border-b border-line px-5 py-3">
                <h2 className="font-semibold text-fg">Referring doctors</h2>
                <p className="text-xs text-fg-subtle">Visits and billing by referral</p>
              </div>
              {data.by_doctor.length ? (
                <BarTable rows={data.by_doctor.map((d) => ({ name: d.name, value: d.visits, extra: rupees(d.billed) }))} valueLabel="Visits" extraLabel="Billed" />
              ) : (
                <p className="px-5 py-6 text-sm text-fg-subtle">No visits in this period.</p>
              )}
            </Card>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <h2 className="font-semibold text-fg">Money received by mode</h2>
              {Object.keys(data.by_mode).length ? (
                <ul className="mt-4 flex flex-col gap-3">
                  {Object.entries(data.by_mode)
                    .sort((a, b) => b[1] - a[1])
                    .map(([mode, amount]) => {
                      const max = Math.max(...Object.values(data.by_mode).map(Number), 1);
                      return (
                        <li key={mode} className="grid grid-cols-[6rem_1fr_6rem] items-center gap-3 text-sm">
                          <span className="text-fg-muted">{PAYMENT_MODES.find((m) => m.value === mode)?.label ?? mode}</span>
                          <span className="h-2.5 rounded-full bg-surface-muted">
                            <span className="block h-2.5 rounded-full bg-accent" style={{ width: `${(Math.max(0, Number(amount)) / max) * 100}%` }} />
                          </span>
                          <span className="text-right tabular">{rupees(Number(amount))}</span>
                        </li>
                      );
                    })}
                </ul>
              ) : (
                <p className="mt-3 text-sm text-fg-subtle">No payments in this period.</p>
              )}
            </Card>
            <Card padded={false} className="overflow-hidden">
              <div className="flex items-baseline justify-between border-b border-line px-5 py-3">
                <h2 className="font-semibold text-fg">Reagent use this month</h2>
                <Link href="/admin/lab/inventory" className="text-sm font-medium text-accent hover:underline">
                  Inventory
                </Link>
              </div>
              {stock.filter((s) => s.is_active).length ? (
                <Table>
                  <THead>
                    <tr>
                      <TH>Item</TH>
                      <TH className="text-right">Runs</TH>
                      <TH className="text-right">Left</TH>
                    </tr>
                  </THead>
                  <TBody>
                    {stock
                      .filter((s) => s.is_active)
                      .sort((a, b) => Number(b.month_runs) - Number(a.month_runs))
                      .slice(0, 8)
                      .map((s) => {
                        const st = stockStatus(s);
                        return (
                          <TR key={s.item_id}>
                            <TD className="text-sm">
                              {s.name}
                              {["out", "low", "expiring"].includes(st.key) ? (
                                <span className="ml-2 inline-flex items-center gap-1 text-xs text-warning">
                                  <AlertTriangle className="size-3" aria-hidden="true" />
                                  {st.label}
                                </span>
                              ) : null}
                            </TD>
                            <TD className="text-right tabular text-sm">{Number(s.month_runs).toLocaleString("en-IN")}</TD>
                            <TD className="text-right tabular text-sm">
                              {Number(s.on_hand_packs).toLocaleString("en-IN", { maximumFractionDigits: 1 })} {s.pack_label}s
                            </TD>
                          </TR>
                        );
                      })}
                  </TBody>
                </Table>
              ) : (
                <p className="px-5 py-6 text-sm text-fg-subtle">
                  No reagents tracked yet. <Link href="/admin/lab/inventory" className="font-medium text-accent hover:underline">Add one</Link> to see usage here.
                </p>
              )}
            </Card>
          </div>
        </>
      )}
    </div>
  );
}

function Kpi({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "warning" }) {
  return (
    <Card>
      <p className="text-sm text-fg-subtle">{label}</p>
      <p className={`mt-1 text-2xl font-semibold tabular ${tone === "warning" ? "text-warning" : "text-fg"}`}>{value}</p>
      {sub ? <p className="mt-1 text-xs text-fg-subtle">{sub}</p> : null}
    </Card>
  );
}

/** Single-series daily bars: one hue, 4px rounded tops, hover shows the day. */
function DayBars({ days }: { days: Insights["by_day"] }) {
  const max = Math.max(1, ...days.map((d) => d.visits));
  const total = days.reduce((n, d) => n + d.visits, 0);
  if (!total) return <p className="mt-4 text-sm text-fg-subtle">No visits in this period.</p>;
  const label = (iso: string) => formatDateOnly(istDay(iso), { day: "numeric", month: "short" });
  const step = Math.ceil(days.length / 8);
  return (
    <div className="mt-4">
      <div className="flex h-44 items-end gap-[2px] border-b border-line" role="img" aria-label={`Visits per day, ${total} in total`}>
        {days.map((d) => (
          <div key={d.day} className="group relative flex h-full flex-1 items-end">
            <div className="w-full rounded-t-[4px] bg-accent/75 transition-colors group-hover:bg-accent" style={{ height: d.visits ? `${Math.max(2, (d.visits / max) * 100)}%` : "0" }} />
            <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded bg-ink-900 px-2 py-1 text-xs text-white group-hover:block">
              {label(d.day)}: {d.visits} visit{d.visits === 1 ? "" : "s"} · {rupees(d.collected)}
            </span>
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex justify-between text-[11px] text-fg-subtle">
        {days.filter((_, i) => i % step === 0).map((d) => (
          <span key={d.day}>{label(d.day)}</span>
        ))}
      </div>
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer text-fg-subtle">Show as table</summary>
        <Table>
          <THead>
            <tr>
              <TH>Day</TH>
              <TH className="text-right">Visits</TH>
              <TH className="text-right">Collected</TH>
            </tr>
          </THead>
          <TBody>
            {days.filter((d) => d.visits || d.collected).map((d) => (
              <TR key={d.day}>
                <TD>{label(d.day)}</TD>
                <TD className="text-right tabular">{d.visits}</TD>
                <TD className="text-right tabular">{rupees(d.collected)}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      </details>
    </div>
  );
}

function BarTable({ rows, valueLabel, extraLabel }: { rows: Array<{ name: string; value: number; extra: string }>; valueLabel: string; extraLabel: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <Table>
      <THead>
        <tr>
          <TH>Name</TH>
          <TH className="w-[40%]">{valueLabel}</TH>
          <TH className="text-right">{extraLabel}</TH>
        </tr>
      </THead>
      <TBody>
        {rows.map((r) => (
          <TR key={r.name}>
            <TD className="text-sm">{r.name}</TD>
            <TD>
              <span className="flex flex-wrap items-center gap-2">
                <span className="h-2 flex-1 rounded-full bg-surface-muted">
                  <span className="block h-2 rounded-full bg-accent" style={{ width: `${(r.value / max) * 100}%` }} />
                </span>
                <span className="w-10 text-right text-sm tabular">{r.value.toLocaleString("en-IN")}</span>
              </span>
            </TD>
            <TD className="text-right text-sm tabular">{r.extra}</TD>
          </TR>
        ))}
      </TBody>
    </Table>
  );
}
