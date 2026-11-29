"use client";

/**
 * /patient/dashboard — Authenticated patient report dashboard.
 *
 * Security:
 * - Requires Supabase auth session; redirects to /patient/login if absent.
 * - Reports are fetched by patient_email = auth.email() (RLS-enforced server-side).
 * - Reports matched only by verified email — NOT by unverified mobile number.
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
  "id" | "report_number" | "patient_name" | "patient_mobile" | "test_name" | "report_date" | "status" | "download_count" | "created_at"
>;

import { CalendarCheck, Download, ExternalLink, FileSearch, FileText, LineChart, Search } from "lucide-react";
import { Alert, Button, Card, EmptyState, Skeleton, buttonClasses } from "@/components/ds";
import { AccountFrame } from "@/components/patient/AccountFrame";
import { PatientHelp } from "@/components/patient/PatientShell";
import { usePatientSession } from "@/components/patient/usePatientSession";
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
  const { user } = usePatientSession();
  const [reports, setReports] = useState<PatientReport[]>([]);
  const [reportQuery, setReportQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  // Per-report download state keyed by report.id
  const [dlStates, setDlStates] = useState<Record<string, DlState>>({});
  const expiryTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const email = user?.email ?? "";
  // Reports made in Nova Lab can also be read on screen, with trends.
  const [smart, setSmart] = useState<Record<string, { visitId: string; flagged: number; total: number }>>({});
  useEffect(() => {
    if (!email) return;
    void loadLabHistory().then((visits) => {
      if (!visits) return;
      setSmart(Object.fromEntries(visits.map((v) => [v.report_number, { visitId: v.visit_id, flagged: v.results.filter((r) => r.flag).length, total: v.results.length }])));
    });
  }, [email]);

  useEffect(() => {
    if (!email) return;
    void (async () => {
      const { data, error } = await supabase
        .from("reports")
        .select("id, report_number, patient_name, patient_mobile, test_name, report_date, status, download_count, created_at")
        .eq("patient_email", email.trim().toLowerCase())
        .eq("status", "ready")
        .order("report_date", { ascending: false });

      setLoadFailed(Boolean(error));
      setReports(data ?? []);
      setLoading(false);
    })();
  }, [email]);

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
      const res = await fetch(
        `${SUPABASE_URL}/functions/v1/fallback-report-lookup`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            apikey: SUPABASE_ANON_KEY,
            Authorization: `Bearer ${session?.access_token}`,
          },
          body: JSON.stringify({
            reportNumber: report.report_number,
            mobile: report.patient_mobile,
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

  const firstName = user?.name ? displayName(user.name).split(" ")[0] : "";
  const people = new Set(reports.map((r) => displayName(r.patient_name)));
  const q = reportQuery.trim().toLocaleLowerCase("en-IN");
  const filteredReports = reports.filter((r) =>
    [r.test_name, r.patient_name, r.report_number].some((v) => v.toLocaleLowerCase("en-IN").includes(q)),
  );

  const busy = !user || loading;

  return (
    <AccountFrame
      user={user}
      title={firstName ? `Hello, ${firstName}` : "Your reports"}
      description={
        user ? (
          <>
            Reports linked to <span className="font-medium text-fg">{user.email}</span>
          </>
        ) : undefined
      }
      actions={
        <Button href="/book/" variant="secondary" size="sm" icon={<CalendarCheck />} className="lg:hidden">
          Book a test
        </Button>
      }
    >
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
            description="Reports appear here once the lab links them to this email. If the lab sent you a report link, open it directly, or find a report by its number."
            action={
              <div className="flex flex-col gap-2 sm:flex-row">
                <Button href="/reports" variant="secondary" icon={<FileSearch />}>
                  Find by report number
                </Button>
                <Button href="/book/">Book a test</Button>
              </div>
            }
          />
        </Card>
      ) : (
        <section className="flex flex-col gap-4">
          <dl className="grid grid-cols-3 divide-x divide-line rounded-lg border border-line bg-surface shadow-xs">
            <div className="px-4 py-3">
              <dt className="text-xs text-fg-subtle">Reports</dt>
              <dd className="tabular mt-0.5 text-xl font-semibold text-fg">{reports.length}</dd>
            </div>
            <div className="px-4 py-3">
              <dt className="text-xs text-fg-subtle">Latest</dt>
              <dd className="mt-0.5 truncate text-sm font-semibold text-fg sm:text-base">
                {formatDateOnly(reports[0].report_date, { day: "numeric", month: "short", year: "numeric" })}
              </dd>
            </div>
            <div className="px-4 py-3">
              <dt className="text-xs text-fg-subtle">People</dt>
              <dd className="tabular mt-0.5 text-xl font-semibold text-fg">{people.size}</dd>
            </div>
          </dl>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="text-sm font-semibold text-fg">
              {reports.length} report{reports.length === 1 ? "" : "s"}, newest first
            </h2>
            {reports.length > 3 ? (
              <div className="relative sm:w-72">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" aria-hidden="true" />
                <input
                  type="search"
                  value={reportQuery}
                  onChange={(e) => setReportQuery(e.target.value)}
                  aria-label="Search your reports"
                  placeholder="Search test or report number"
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
                return (
                  <li key={report.id}>
                    <article className="flex flex-col gap-4 rounded-lg border border-line bg-surface p-5 shadow-xs sm:flex-row sm:items-center">
                      <span className="hidden size-11 shrink-0 place-items-center rounded-md bg-teal-50 text-accent sm:grid">
                        <FileText className="size-5" aria-hidden="true" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <h3 className="font-semibold text-fg">{report.test_name}</h3>
                        <p className="mt-1 text-sm text-fg-muted">
                          {formatDateOnly(report.report_date, { day: "numeric", month: "long", year: "numeric" })}
                          <span className="text-fg-subtle"> · {displayName(report.patient_name)}</span>
                        </p>
                        <p className="mt-0.5 font-mono text-xs text-fg-subtle">{report.report_number}</p>
                        {smart[report.report_number] ? (
                          <p className="mt-1.5 text-sm">
                            <a href={`/patient/results/?visit=${smart[report.report_number].visitId}`} className="inline-flex items-center gap-1.5 font-semibold text-accent hover:underline">
                              <LineChart className="size-4" aria-hidden="true" />
                              View results on screen
                            </a>
                            <span className="ml-2 text-fg-subtle">
                              {smart[report.report_number].flagged
                                ? `${smart[report.report_number].flagged} of ${smart[report.report_number].total} outside normal`
                                : "All within normal"}
                            </span>
                          </p>
                        ) : null}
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
                      <div className="sm:shrink-0">
                        {dl.phase === "ready" ? (
                          <a
                            href={dl.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={buttonClasses({ variant: "accent", block: true, className: "sm:w-auto" })}
                          >
                            <ExternalLink className="size-[1.125rem]" aria-hidden="true" />
                            Open PDF
                          </a>
                        ) : (
                          <Button
                            block
                            className="sm:w-auto"
                            icon={<Download />}
                            loading={dl.phase === "loading"}
                            onClick={() => void handleGetLink(report)}
                          >
                            {dl.phase === "loading" ? "Preparing…" : "Get report"}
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

      <div className="border-t border-line pt-8">
        <PatientHelp />
      </div>
      <p className="text-center text-xs leading-5 text-fg-subtle">
        Please discuss your results with your doctor. Reports are shown only for the email you signed in with.
      </p>
    </AccountFrame>
  );
}
