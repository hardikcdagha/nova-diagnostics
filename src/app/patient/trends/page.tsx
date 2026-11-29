"use client";

/**
 * /patient/trends — every value measured for a person across their Nova Lab
 * reports, newest value first, with a trend for anything measured twice or more.
 */

import { useEffect, useMemo, useState } from "react";
import { LineChart, Search } from "lucide-react";
import { Badge, Button, Card, Drawer, EmptyState, Segmented, Skeleton } from "@/components/ds";
import { AccountFrame } from "@/components/patient/AccountFrame";
import { RangeBar, Sparkline, TrendChart } from "@/components/patient/ResultVisuals";
import { usePatientSession } from "@/components/patient/usePatientSession";
import { displayName } from "@/lib/names";
import { displayValue, flagWord, isNumeric, loadLabHistory, shortDate, trendFor, type PatientResult, type PatientVisit } from "@/lib/patientResults";

type Latest = { r: PatientResult; date: string; count: number };

export default function PatientTrendsPage() {
  const { user } = usePatientSession();
  const [visits, setVisits] = useState<PatientVisit[] | null | undefined>(undefined);
  const [person, setPerson] = useState("");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<Latest | null>(null);

  useEffect(() => {
    if (!user) return;
    void loadLabHistory().then((v) => {
      setVisits(v);
      if (v?.length) setPerson(v[0].patient_name);
    });
  }, [user]);

  const people = useMemo(() => {
    const seen = new Map<string, string>();
    for (const v of visits ?? []) if (!seen.has(v.patient_name.toLowerCase())) seen.set(v.patient_name.toLowerCase(), v.patient_name);
    return [...seen.values()];
  }, [visits]);

  const latest = useMemo(() => {
    const m = new Map<string, Latest>();
    for (const v of (visits ?? []).filter((x) => x.patient_name.toLowerCase() === person.toLowerCase())) {
      const date = v.published_at ?? v.visit_date;
      for (const r of v.results) {
        const cur = m.get(r.parameter_id);
        if (!cur) m.set(r.parameter_id, { r, date, count: 1 });
        else {
          cur.count += 1;
          if (date > cur.date) {
            cur.r = r;
            cur.date = date;
          }
        }
      }
    }
    const s = q.trim().toLowerCase();
    return [...m.values()]
      .filter((x) => !s || x.r.name.toLowerCase().includes(s) || (x.r.panel ?? x.r.test).toLowerCase().includes(s))
      .sort((a, b) => Number(Boolean(b.r.flag)) - Number(Boolean(a.r.flag)) || b.count - a.count || a.r.name.localeCompare(b.r.name));
  }, [visits, person, q]);

  if (!user || visits === undefined) {
    return (
      <AccountFrame user={user} title="Trends">
        <Skeleton className="h-80 w-full" />
      </AccountFrame>
    );
  }

  return (
    <AccountFrame user={user} title="Trends" description="How each value has changed across your reports from Nova Diagnostics.">
      {!visits || visits.length === 0 ? (
        <Card padded={false}>
          <EmptyState
            icon={<LineChart />}
            title="No trends yet"
            description="Trends appear for reports made in the lab's new system. Older PDF reports stay on the Reports page."
            action={<Button href="/patient/dashboard/">Back to reports</Button>}
          />
        </Card>
      ) : (
        <>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            {people.length > 1 ? (
              <div className="overflow-x-auto">
                <Segmented label="Person" value={person} onChange={setPerson} options={people.map((p) => ({ value: p, label: displayName(p) }))} />
              </div>
            ) : (
              <p className="text-sm text-fg-muted">{displayName(person)}</p>
            )}
            <div className="relative sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" aria-hidden="true" />
              <input
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                aria-label="Search tests"
                placeholder="Search, e.g. sugar, haemoglobin"
                className="h-10 w-full rounded-md border border-line-input bg-surface pl-9 pr-3 text-sm text-fg shadow-xs outline-none placeholder:text-fg-subtle focus:border-focus focus:shadow-focus"
              />
            </div>
          </div>

          <ul className="grid gap-3 sm:grid-cols-2">
            {latest.map((x) => {
              const points = trendFor(visits, person, x.r.parameter_id);
              return (
                <li key={x.r.parameter_id}>
                  <button
                    type="button"
                    onClick={() => setOpen(x)}
                    className="flex h-full w-full flex-col gap-2 rounded-lg border border-line bg-surface p-4 text-left shadow-xs transition-[border-color,box-shadow] hover:border-line-strong hover:shadow-sm"
                  >
                    <span className="flex items-start justify-between gap-3">
                      <span className="min-w-0">
                        <span className="block font-medium text-fg">{x.r.name}</span>
                        <span className="block text-xs text-fg-subtle">{x.r.panel ?? x.r.test} · {x.count} result{x.count === 1 ? "" : "s"}</span>
                      </span>
                      <Sparkline points={points} />
                    </span>
                    <span className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                      <span className="text-lg font-semibold tabular text-fg">{displayValue(x.r)}</span>
                      {x.r.unit ? <span className="text-sm text-fg-subtle">{x.r.unit}</span> : null}
                      <Badge tone={x.r.flag === "LL" || x.r.flag === "HH" ? "danger" : x.r.flag ? "warning" : "success"}>{flagWord(x.r.flag)}</Badge>
                      <span className="text-xs text-fg-subtle">{shortDate(x.date)}</span>
                    </span>
                    {isNumeric(x.r) ? <RangeBar value={Number(x.r.value_num)} low={x.r.ref_low} high={x.r.ref_high} flag={x.r.flag} /> : null}
                  </button>
                </li>
              );
            })}
          </ul>
          {latest.length === 0 ? <p className="text-sm text-fg-muted">Nothing matches that search.</p> : null}
        </>
      )}

      {open ? (
        <Drawer open onClose={() => setOpen(null)} width="lg" title={open.r.name} subtitle={displayName(person)}>
          <div className="flex flex-col gap-4">
            {trendFor(visits ?? [], person, open.r.parameter_id).length ? (
              <TrendChart points={trendFor(visits ?? [], person, open.r.parameter_id)} unit={open.r.unit} decimals={open.r.decimals} />
            ) : (
              <p className="text-sm text-fg-muted">
                Latest: <b className="text-fg">{displayValue(open.r)}</b> on {shortDate(open.date)}. A trend chart appears for number results.
              </p>
            )}
            {open.r.ref_text ? <p className="text-sm text-fg-muted">Normal range on the latest report: <b className="text-fg">{open.r.ref_text}{open.r.unit ? ` ${open.r.unit}` : ""}</b>.</p> : null}
            {open.r.interpretation ? <div className="rounded-lg border border-line bg-canvas p-4 text-sm leading-6 text-fg-muted">{open.r.interpretation}</div> : null}
          </div>
        </Drawer>
      ) : null}
    </AccountFrame>
  );
}
