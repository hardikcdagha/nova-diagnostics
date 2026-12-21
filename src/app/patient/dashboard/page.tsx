"use client";
import { PatientSelect } from "@/components/forms/PatientSelect";

/**
 * /patient/dashboard — Authenticated patient report dashboard.
 *
 * Security:
 * - Requires Supabase auth session; redirects to /patient/login if absent.
 * - The reports RPC resolves explicit releases and verified clinical history.
 *   The browser never supplies an email or chart ID to select reports.
 * - Downloads use the fallback-report-lookup Edge Function (signed URL, 8-min TTL).
 * - Service role key is never used in frontend code.
 *
 * Download UX note:
 * Mobile Safari/Chrome block any programmatic navigation (window.open, anchor.click)
 * that happens after an async/await gap. The solution: fetch the signed URL in the
 * background, store it in state, then render a real <a href> that the user taps
 * directly. A real tap is always a genuine user gesture and is never blocked.
 */

import { useEffect, useRef, useState } from "react";
import { patientSupabase as supabase } from "@/lib/supabase/patientClient";
import type { Report } from "@/lib/supabase/types";

// Narrow type — only the columns we SELECT (avoids exposing token/file_path to the bundle)
type PatientReport = Pick<
  Report,
  "id" | "report_number" | "patient_name" | "test_name" | "report_date" | "status" | "download_count" | "created_at"
>;

import { CalendarCheck, CircleAlert, CircleCheck, Download, ExternalLink, FileSearch, FileText, LineChart, Search } from "lucide-react";
import { Alert, Button, Card, EmptyState, Skeleton, buttonClasses } from "@/components/ds";
import { AccountFrame } from "@/components/patient/AccountFrame";
import { PatientHelp } from "@/components/patient/PatientShell";
import { VerifyProfile } from "@/components/patient/VerifyProfile";
import { usePatientSession, type PatientUser } from "@/components/patient/usePatientSession";
import { loadLabHistory } from "@/lib/patientResults";
import { formatDateOnly } from "@/lib/format";
import { displayName } from "@/lib/names";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

// Signed URLs have an 8-minute TTL — expire UI state at 7 min to be safe.
const SIGNED_URL_TTL_MS = 7 * 60 * 1000;

type DlState =
  | { phase: "idle" }
  | { phase: "loading" }
  | { phase: "ready"; url: string }
  | { phase: "error"; msg: string };

export default function PatientDashboardPage() {
  const { user, refresh } = usePatientSession();
  // Reset old rows, signed URLs and search state when the account or proof changes.
  return (
    <ReportList
      key={JSON.stringify([user?.id, user?.email, user?.linkState])}
      user={user}
      refreshProfile={refresh}
    />
  );
}

function ReportList({ user, refreshProfile }: { user: PatientUser | null; refreshProfile: () => Promise<void> }) {
  const [reports, setReports] = useState<PatientReport[]>([]);
  const [reportQuery, setReportQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  // Per-report download state keyed by report.id
  const [dlStates, setDlStates] = useState<Record<string, DlState>>({});
  const expiryTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const accountId = user?.id;
  // Reports made in Nova Lab can also be read on screen, with trends.
  const [smart, setSmart] = useState<Record<string, { visitId: string; flagged: number; total: number }>>();
  useEffect(() => {
    if (!accountId) return;
    let active = true;
    let pending = false;
    let lastList = "";
    async function refresh() {
      if (!active || pending || document.hidden) return;
      pending = true;
      try {
        const { data, error } = await supabase.rpc("nova_my_reports").select("id, report_number, patient_name, test_name, report_date, status, download_count, created_at");
        if (!active) return;
        if (error) throw error;
        const items = (data ?? []) as PatientReport[];
        setReports(items);
        setLoading(false);
        setLoadFailed(false);
        // Avoid fetching complete results every time we check for a release.
        const signature = JSON.stringify(items.map((r) => r.id));
        if (signature !== lastList) {
          const visits = await loadLabHistory();
          if (!active) return;
          if (visits) lastList = signature;
          setSmart(Object.fromEntries((visits ?? []).map((v) => [
            v.report_number,
            { visitId: v.visit_id, flagged: v.results.filter((r) => r.flag).length, total: v.results.length },
          ])));
        }
      } catch {
        if (active && !lastList) {
          setLoadFailed(true);
          setLoading(false);
        }
      } finally {
        pending = false;
      }
    }
    void refresh();
    const timer = window.setInterval(refresh, 30000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [accountId]);

  // Clear all expiry timers on unmount
  useEffect(() => {
    const timers = expiryTimers.current;
    return () => {
      Object.values(timers).forEach(clearTimeout);
    };
  }, []);

  const setDl = (id: string, state: DlState) =>
    setDlStates((prev) => ({ ...prev, [id]: state }));

  const handleGetLink = async (report: PatientReport) => {
    const current = dlStates[report.id];
    // If a URL is already ready, nothing to do — the user just needs to tap the link.
    if (current?.phase === "loading" || current?.phase === "ready") return;

    setDl(report.id, { phase: "loading" });
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("Missing session");
      const res = await fetch(
        `${SUPABASE_URL}/functions/v1/fallback-report-lookup`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            apikey: SUPABASE_ANON_KEY,
            Authorization: `Bearer ${session.access_token}`,
          },
          body: JSON.stringify({
            reportNumber: report.report_number,
            fromAccount: true,
          }),
        }
      );
      const json = await res.json();

      if (json.signedUrl) {
        setDl(report.id, { phase: "ready", url: json.signedUrl });

        // Auto-expire the link state when the signed URL becomes invalid
        clearTimeout(expiryTimers.current[report.id]);
        expiryTimers.current[report.id] = setTimeout(() => {
          setDl(report.id, { phase: "idle" });
        }, SIGNED_URL_TTL_MS);
      } else {
        setDl(report.id, { phase: "error", msg: "We couldn't prepare this report. Please try again." });
        setTimeout(() => setDl(report.id, { phase: "idle" }), 5000);
      }
    } catch {
      setDl(report.id, { phase: "error", msg: "We couldn't connect. Check your connection and try again." });
      setTimeout(() => setDl(report.id, { phase: "idle" }), 5000);
    }
  };

  const [person,setPerson]=useState("");
  const people = new Set(reports.map((r) => displayName(r.patient_name)));
  const q = reportQuery.trim().toLocaleLowerCase("en-IN");
  const filteredReports = reports.filter((r) =>
    (!person||displayName(r.patient_name)===person)&&[r.test_name, r.patient_name, r.report_number].some((v) => v.toLocaleLowerCase("en-IN").includes(q)),
  );

  const busy = !user || loading;
  const needsProof = user?.linkState === "ambiguous" || user?.linkState === "reverify";
  const showVerification = reports.length === 0 && (needsProof || user?.linkState === "unlinked");

  return (
    <AccountFrame
      user={user}
      title="Your reports"
      actions={
        <Button href="/book/" variant="secondary" size="sm" icon={<CalendarCheck />} className="lg:hidden">
          Book a test
        </Button>
      }
    >
      {!busy && !loadFailed && showVerification && (
        <VerifyProfile state={user.linkState} email={user.email} onChange={refreshProfile} reports />
      )}
      {busy ? (
        <div className="flex flex-col gap-3" aria-busy="true" aria-label="Loading your reports">
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : loadFailed ? (
        <Alert
          tone="danger"
          title="We couldn't load your reports"
          action={
            <Button variant="secondary" size="sm" onClick={() => window.location.reload()}>
              Try again
            </Button>
          }
        >
          This is usually a connection problem. If it keeps happening, WhatsApp or call the lab and we&apos;ll send your report directly.
        </Alert>
      ) : reports.length === 0 ? (
        <Card padded={false}>
          <EmptyState
            icon={<FileText />}
            title="No reports here yet"
            description={needsProof
              ? "New reports sent to your email appear here once released. To find older records, use the verification option above."
              : "Reports from before you signed up appear here when we can match them to your lab record. New reports appear once the lab releases them."}
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <Button href="/reports" variant="secondary" icon={<FileSearch />}>
                  Find by report number
                </Button>
                <Button className="lg:hidden" href="/book/">Book a test</Button>
              </div>
            }
          />
        </Card>
      ) : (
        <section className="flex flex-col gap-4">
          <dl className="nova-metrics">
            <div className="px-4 py-3">
              <dt className="text-xs text-fg-subtle">Reports</dt>
              <dd className="tabular mt-0.5 text-xl font-semibold text-fg">{reports.length}</dd>
            </div>
            <div className="px-4 py-3">
              <dt className="text-xs text-fg-subtle">Latest</dt>
              <dd className="tabular">
                {formatDateOnly(reports[0].report_date, { day: "numeric", month: "short", year: "numeric" })}
              </dd>
            </div>
            <div className="px-4 py-3">
              <dt className="text-xs text-fg-subtle">People</dt>
              <dd className="tabular mt-0.5 text-xl font-semibold text-fg">{people.size}</dd>
            </div>
          </dl>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="text-sm font-semibold text-fg" aria-live="polite">
              {q||person ? `${filteredReports.length} of ${reports.length} reports` : "Reports by date"} · Newest first
            </h2>
            {people.size>1&&<div className="min-w-40"><PatientSelect id="reports-person" aria-label="Patient" value={person} options={[{label:"All patients",value:""},...people]} onChange={setPerson}/></div>}
            {reports.length > 3 ? (
              <div className="relative sm:w-80">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" aria-hidden="true" />
                <input
                  type="search"
                  value={reportQuery}
                  onChange={(e) => setReportQuery(e.target.value)}
                  aria-label="Search your reports"
                  placeholder="Search by test, name or number"
                  className="h-10 w-full rounded-md border border-line-input bg-surface pl-9 pr-3 text-sm text-fg shadow-xs outline-none placeholder:text-fg-subtle focus:border-focus focus:shadow-focus"
                />
              </div>
            ) : null}
          </div>

          {filteredReports.length === 0 ? (
            <Card className="text-center">
              <p className="font-semibold text-fg">No matching reports</p>
              <button type="button" onClick={() => setReportQuery("")} className="mt-2 text-sm font-semibold text-accent hover:underline">
                Clear search
              </button>
            </Card>
          ) : (
            <ul className="flex flex-col gap-3">
              {filteredReports.map((report) => {
                const dl = dlStates[report.id] ?? { phase: "idle" };
                const summary = smart?.[report.report_number];
                return (
                  <li key={report.id}>
                    <article className="nova-report" aria-labelledby={`report-${report.id}`}>
                      <span className="nova-file" aria-hidden="true"><FileText size={21} /></span>
                      <div className="nova-report-details">
                        <h3 id={`report-${report.id}`}>{report.test_name}</h3>
                        <p>
                          {formatDateOnly(report.report_date, { day: "numeric", month: "long", year: "numeric" })}
                          <span className="text-fg-subtle"> · {displayName(report.patient_name)}</span>
                        </p>
                        <p className="font-mono text-xs text-fg-subtle">{report.report_number}</p>
                        {/* Keep the download target still while the optional results load. */}
                        {!smart && (
                          <div className="nova-result-status" aria-hidden="true">
                            <Skeleton className="h-[1lh] w-40" />
                          </div>
                        )}
                        {summary && summary.total > 0 && (
                          <p className="nova-result-status" data-flagged={summary.flagged > 0}>
                            {summary.flagged ? <CircleAlert size={16} aria-hidden /> : <CircleCheck size={16} aria-hidden />}
                            {summary.flagged
                              ? `${summary.flagged} of ${summary.total} outside normal range`
                              : "All within normal range"}
                          </p>
                        )}
                        {dl.phase === "error" ? (
                          <p role="alert" className="mt-2 text-sm font-medium text-danger">
                            {dl.msg}
                          </p>
                        ) : null}
                        {dl.phase === "ready" ? (
                          <p role="status" className="mt-2 text-sm text-success">
                            Ready. Tap Open PDF. The link works for a few minutes.
                          </p>
                        ) : null}
                      </div>
                      <div className="nova-report-actions">
                        {!smart && <Skeleton className="h-11 w-full rounded-full" />}
                        {summary && (
                          <a className={buttonClasses({ variant: "secondary" })} href={`/patient/results/?visit=${summary.visitId}`}>
                            <LineChart aria-hidden />
                            <span>View results<span className="nova-on-screen"> on screen</span></span>
                          </a>
                        )}
                        {dl.phase === "ready" ? (
                          <a
                            href={dl.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={buttonClasses({ variant: "accent" })}
                          >
                            <ExternalLink className="size-[1.125rem]" aria-hidden="true" />
                            Open PDF
                          </a>
                        ) : (
                          <Button
                            icon={<Download />}
                            loading={dl.phase === "loading"}
                            onClick={() => void handleGetLink(report)}
                          >
                            {dl.phase === "loading" ? "Preparing…" : "Download PDF"}
                          </Button>
                        )}
                      </div>
                    </article>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {!busy && !loadFailed && needsProof && reports.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer py-3 font-semibold text-accent">Missing an older report?</summary>
          <VerifyProfile state={user.linkState} email={user.email} onChange={refreshProfile} reports />
        </details>
      )}
      <div className="border-t border-line pt-8">
        <PatientHelp />
      </div>
      <p className="text-center text-xs leading-5 text-fg-subtle">
        Please discuss your results with your doctor. Only released reports linked to your account are shown.
      </p>
    </AccountFrame>
  );
}
