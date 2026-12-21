"use client";

/**
 * /patient/results/?visit=<id> — one report as an on-screen smart report:
 * every value against its normal range, the previous value, and a trend.
 * Data comes from patient_lab_history(), which returns only this patient's
 * own verified results from published reports.
 */

import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, CheckCircle2, Download, ExternalLink, LineChart, TriangleAlert } from "lucide-react";
import { Alert, Badge, Button, Card, Drawer, EmptyState, Segmented, Skeleton, buttonClasses } from "@/components/ds";
import { AccountFrame } from "@/components/patient/AccountFrame";
import { PatientHelp } from "@/components/patient/PatientShell";
import { RangeBar, Sparkline, TrendChart } from "@/components/patient/ResultVisuals";
import { usePatientSession } from "@/components/patient/usePatientSession";
import { displayName } from "@/lib/names";
import { displayValue, flagWord, isNumeric, loadLabHistory, shortDate, trendFor, type PatientResult, type PatientVisit } from "@/lib/patientResults";
import { patientSupabase } from "@/lib/supabase/patientClient";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

function ResultsInner() {
  const visitId = useSearchParams().get("visit") ?? "";
  const { user } = usePatientSession();
  const [visits, setVisits] = useState<PatientVisit[] | null | undefined>(undefined);
  const [onlyFlagged, setOnlyFlagged] = useState<"all" | "flagged">("all");
  const [detail, setDetail] = useState<PatientResult | null>(null);
  const [pdf, setPdf] = useState<{ phase: "idle" | "loading" | "ready" | "error"; url?: string }>({ phase: "idle" });

  useEffect(() => {
    if (!user) return;
    void loadLabHistory().then(setVisits);
  }, [user]);

  const visit = visits?.find((v) => v.visit_id === visitId) ?? null;
  const person = visit?.patient_name ?? "";

  const previous = useMemo(() => {
    if (!visits || !visit) return new Map<string, { value: number; date: string } | null>();
    const before = visits
      .filter((v) => v.patient_name.toLowerCase() === person.toLowerCase() && (v.published_at ?? v.visit_date) < (visit.published_at ?? visit.visit_date))
      .sort((a, b) => (b.published_at ?? b.visit_date).localeCompare(a.published_at ?? a.visit_date));
    const m = new Map<string, { value: number; date: string } | null>();
    for (const r of visit.results) {
      const hit = before.map((v) => ({ v, r: v.results.find((x) => x.parameter_id === r.parameter_id && isNumeric(x)) })).find((x) => x.r);
      m.set(r.parameter_id, hit?.r ? { value: Number(hit.r.value_num), date: hit.v.published_at ?? hit.v.visit_date } : null);
    }
    return m;
  }, [visits, visit, person]);

  const getPdf = async () => {
    if (!visit) return;
    setPdf({ phase: "loading" });
    try {
      const { data: rep } = await patientSupabase.rpc("nova_my_reports").select("report_number, patient_mobile").eq("report_number", visit.report_number).maybeSingle();
      const {
        data: { session },
      } = await patientSupabase.auth.getSession();
      if (!rep || !session) throw new Error("missing");
      const res = await fetch(`${SUPABASE_URL}/functions/v1/fallback-report-lookup`, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ reportNumber: rep.report_number, mobile: rep.patient_mobile }),
      });
      const json = await res.json();
      if (!json.signedUrl) throw new Error("no url");
      setPdf({ phase: "ready", url: json.signedUrl });
    } catch {
      setPdf({ phase: "error" });
    }
  };

  if (!user || visits === undefined) {
    return (
      <AccountFrame user={user} title="Your results">
        <Skeleton className="h-96 w-full" />
      </AccountFrame>
    );
  }
  if (visits === null || !visit) {
    return (
      <AccountFrame user={user} title="Your results">
        <Card padded={false}>
          <EmptyState
            icon={<LineChart />}
            title={visits === null ? "On-screen results aren't available yet" : "This report isn't available"}
            description={visits === null ? "Your PDF reports are still on the Reports page." : "It may have been withdrawn, or it belongs to a different account. Your other reports are on the Reports page."}
            action={<Button href="/patient/dashboard/">Back to reports</Button>}
          />
        </Card>
      </AccountFrame>
    );
  }

  const flagged = visit.results.filter((r) => r.flag);
  const shown = onlyFlagged === "flagged" ? flagged : visit.results;
  const groups: Array<{ title: string; rows: PatientResult[] }> = [];
  for (const r of shown) {
    const title = r.panel ?? r.test;
    const last = groups[groups.length - 1];
    if (last && last.title === title) last.rows.push(r);
    else groups.push({ title, rows: [r] });
  }
  const tests = [...new Set(visit.results.map((r) => r.test))];

  return (
    <AccountFrame
      user={user}
      title={tests.length === 1 ? tests[0] : "Your results"}
      description={
        <>
          {displayName(visit.patient_name)} · {shortDate(visit.published_at ?? visit.visit_date)} · Lab no. {visit.lab_no}
          {visit.doctor_name ? ` · Referred by ${visit.doctor_name}` : ""}
        </>
      }
      actions={
        pdf.phase === "ready" && pdf.url ? (
          <a href={pdf.url} target="_blank" rel="noopener noreferrer" className={buttonClasses({ variant: "accent", size: "sm" })}>
            <ExternalLink className="size-4" aria-hidden="true" /> Open PDF
          </a>
        ) : (
          <Button size="sm" variant="secondary" icon={<Download />} loading={pdf.phase === "loading"} onClick={() => void getPdf()}>
            {pdf.phase === "error" ? "Try PDF again" : "Get PDF"}
          </Button>
        )
      }
    >
      <a href="/patient/dashboard/" className="-mt-2 inline-flex min-h-11 items-center gap-1.5 self-start text-sm font-medium text-accent hover:underline">
        <ArrowLeft className="size-4" aria-hidden="true" /> All reports
      </a>

      <Card className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          {flagged.length ? (
            <span className="grid size-11 place-items-center rounded-full bg-warning-soft text-warning">
              <TriangleAlert className="size-5" aria-hidden="true" />
            </span>
          ) : (
            <span className="grid size-11 place-items-center rounded-full bg-success-soft text-success">
              <CheckCircle2 className="size-5" aria-hidden="true" />
            </span>
          )}
          <div>
            <p className="font-semibold text-fg">
              {visit.results.length - flagged.length} of {visit.results.length} within the normal range
            </p>
            <p className="text-sm text-fg-muted">
              {flagged.length ? `${flagged.length} outside it: ${flagged.map((r) => r.name).join(", ")}.` : "Nothing outside the normal range."}
            </p>
          </div>
        </div>
        {flagged.length ? (
          <Segmented
            label="Show"
            value={onlyFlagged}
            onChange={setOnlyFlagged}
            options={[
              { value: "all", label: "All results" },
              { value: "flagged", label: `Outside range (${flagged.length})` },
            ]}
          />
        ) : null}
      </Card>

      {groups.map((g) => (
        <Card key={g.title} padded={false} className="overflow-hidden">
          <h2 className="border-b border-line px-5 py-3 text-sm font-semibold uppercase tracking-wide text-accent">{g.title}</h2>
          <ul className="divide-y divide-line">
            {g.rows.map((r) => {
              const prev = previous.get(r.parameter_id) ?? null;
              const trend = trendFor(visits, person, r.parameter_id);
              const num = isNumeric(r);
              const change = num && prev ? Number(r.value_num) - prev.value : null;
              return (
                <li key={r.parameter_id} className="grid gap-3 px-5 py-4 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_auto] sm:items-center">
                  <div className="min-w-0">
                    <p className="font-medium text-fg">{r.name}</p>
                    {r.ref_text ? <p className="text-xs text-fg-subtle">Normal: {r.ref_text}{r.unit ? ` ${r.unit}` : ""}</p> : null}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                      <span className={`text-lg tabular ${r.flag ? "font-bold text-fg" : "font-semibold text-fg"}`}>{displayValue(r)}</span>
                      {r.unit ? <span className="text-sm text-fg-subtle">{r.unit}</span> : null}
                      <Badge tone={r.flag === "LL" || r.flag === "HH" ? "danger" : r.flag ? "warning" : "success"}>{flagWord(r.flag)}</Badge>
                    </div>
                    {num ? <RangeBar value={Number(r.value_num)} low={r.ref_low} high={r.ref_high} flag={r.flag} className="mt-1.5 max-w-xs" /> : null}
                    {prev && change != null ? (
                      <p className="mt-1 flex items-center gap-1 text-xs text-fg-subtle">
                        {change > 0 ? <ArrowUp className="size-3.5" aria-hidden="true" /> : change < 0 ? <ArrowDown className="size-3.5" aria-hidden="true" /> : <ArrowRight className="size-3.5" aria-hidden="true" />}
                        {change === 0 ? "Same as" : change > 0 ? "Up from" : "Down from"} {prev.value.toLocaleString("en-IN", { maximumFractionDigits: r.decimals })} on {shortDate(prev.date)}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-3 sm:justify-end">
                    <Sparkline points={trend} />
                    {trend.length >= 2 || r.interpretation ? (
                      <button type="button" onClick={() => setDetail(r)} aria-label={`${trend.length >= 2 ? "Trend for" : "About"} ${r.name}`} className="min-h-11 min-w-11 text-sm font-semibold text-accent hover:underline">
                        {trend.length >= 2 ? "Trend" : "About"}
                      </button>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      ))}

      <Alert tone="info">
        These results are for your doctor to interpret alongside your symptoms and history. A value just outside the range is often not a concern on its own. If you have questions, the lab is happy to help.
      </Alert>
      <PatientHelp message={`Hello Nova Diagnostics, I have a question about my report ${visit.report_number}.`} />

      {detail ? (
        <Drawer open onClose={() => setDetail(null)} width="lg" title={detail.name} subtitle={`${displayName(person)} · ${detail.unit ?? ""}`}>
          <div className="flex flex-col gap-5">
            {trendFor(visits, person, detail.parameter_id).length ? (
              <TrendChart points={trendFor(visits, person, detail.parameter_id)} unit={detail.unit} decimals={detail.decimals} />
            ) : null}
            {detail.ref_text ? (
              <p className="text-sm text-fg-muted">
                Normal range on this report: <b className="text-fg">{detail.ref_text}{detail.unit ? ` ${detail.unit}` : ""}</b>. Ranges depend on age and sex, and can differ between labs.
              </p>
            ) : null}
            {detail.interpretation ? (
              <div className="rounded-lg border border-line bg-canvas p-4 text-sm leading-6 text-fg-muted">
                <p className="mb-1 font-semibold text-fg">From the lab</p>
                {detail.interpretation}
              </div>
            ) : null}
          </div>
        </Drawer>
      ) : null}
    </AccountFrame>
  );
}

export default function PatientResultsPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full" />}>
      <ResultsInner />
    </Suspense>
  );
}
