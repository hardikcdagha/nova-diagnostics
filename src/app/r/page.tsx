"use client";

/**
 * /r/?t=<token> — Secure patient report page.
 *
 * Static shell served at /r/index.html. The token comes from the ?t= query
 * parameter and is checked by the verify-report-token Edge Function.
 *
 * Security flow:
 * 1. Extract token from URL path
 * 2. Call verify-report-token Edge Function (POST, no JWT required)
 *    → Edge Function hashes token, looks up by hash, validates status/expiry
 *    → Returns safe metadata (no file path, no raw token)
 * 3. On Download click, call the same function with ?action=download
 *    → Edge Function generates a signed URL (8 min TTL), increments download_count, logs access
 *    → One PDF powers both the preview and the download, including direct email links.
 */

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Clock, ShieldCheck, XCircle } from "lucide-react";
import { ReportPdfButton } from "@/components/patient/ReportPdfButton";
import { PatientHelp } from "@/components/patient/PatientShell";
import { ReportCard } from "@/components/patient/ReportCard";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

type State =
  | { phase: "loading" }
  | { phase: "ready"; data: ReportMeta }
  | { phase: "error"; code: "not_found" | "expired" | "revoked" | "limit_reached" | "server_error" }
  | { phase: "download_error" };

interface ReportMeta {
  reportNumber: string;
  patientName: string;
  testName: string;
  reportDate: string;
}

const ERROR_CONTENT: Record<string, { tone: "warning" | "danger" | "neutral"; title: string; body: string }> = {
  not_found: {
    tone: "warning",
    title: "We couldn't find this report",
    body: "The link may be incomplete. Try opening it again from the original message, or contact the lab and we'll send it again.",
  },
  expired: {
    tone: "warning",
    title: "This link has expired",
    body: "For your privacy, report links expire. Contact the lab and we'll send you a new one.",
  },
  revoked: {
    tone: "danger",
    title: "This link is no longer active",
    body: "The lab has turned this link off, usually because a new one was sent. Use the latest message from Nova, or contact us.",
  },
  limit_reached: {
    tone: "danger",
    title: "Download limit reached",
    body: "This report has been downloaded the maximum number of times. Contact the lab for a new link.",
  },
  server_error: {
    tone: "neutral",
    title: "Something went wrong",
    body: "We couldn't load your report just now. Please try again in a minute.",
  },
};

async function verify(token: string, download = false) {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/verify-report-token${download ? "?action=download" : ""}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON_KEY },
    body: JSON.stringify({ token }),
    referrerPolicy: "no-referrer",
  });
  return res.json();
}

export default function ReportPage() {
  const [state, setState] = useState<State>({ phase: "loading" });
  const [token, setToken] = useState<string | null>(null);
  const [autoDownload, setAutoDownload] = useState(false);

  useEffect(() => {
    void (async () => {
      const t = new URLSearchParams(window.location.search).get("t");
      await Promise.resolve();
      setToken(t);
      if (!t) {
        setState({ phase: "error", code: "not_found" });
        return;
      }
      const wantsDownload = new URLSearchParams(window.location.search).get("dl") === "1";
      try {
        const json = await verify(t);
        if (json.error) setState({ phase: "error", code: json.error });
        else {
          setState({ phase: "ready", data: json as ReportMeta });
          setAutoDownload(wantsDownload);
        }
      } catch {
        setState({ phase: "error", code: "server_error" });
      }
    })();
  }, []);

  async function getUrl() {
    if (!token) throw new Error("Missing report link");
    const json = await verify(token, true);
    if (json.error && json.error !== "server_error") setState({ phase: "error", code: json.error });
    return json.signedUrl;
  }

  if (state.phase === "loading") {
    return (
      <div className="flex min-h-[60vh] items-center justify-center px-4" role="status">
        <div className="text-center">
          <div className="mx-auto size-10 animate-spin rounded-full border-2 border-line border-t-accent" aria-hidden="true" />
          <p className="mt-4 text-sm text-fg-muted">Opening your report…</p>
        </div>
      </div>
    );
  }

  if (state.phase === "error" || state.phase === "download_error") {
    const code = state.phase === "download_error" ? "server_error" : state.code;
    const content = ERROR_CONTENT[code] ?? ERROR_CONTENT.server_error;
    const iconBox =
      content.tone === "danger" ? "bg-danger-soft text-danger" : content.tone === "warning" ? "bg-warning-soft text-warning" : "bg-surface-muted text-fg-subtle";
    return (
      <div className="mx-auto flex w-full max-w-md flex-col gap-8 px-4 py-12 sm:py-16">
        <div className="rounded-lg border border-line bg-surface p-6 text-center shadow-sm sm:p-8">
          <span className={`mx-auto grid size-14 place-items-center rounded-full ${iconBox}`}>
            {code === "expired" ? <Clock className="size-7" aria-hidden="true" /> : code === "server_error" ? <AlertTriangle className="size-7" aria-hidden="true" /> : <XCircle className="size-7" aria-hidden="true" />}
          </span>
          <h1 className="mt-5 font-display text-display-md font-medium text-fg">{content.title}</h1>
          <p className="mt-3 text-[0.9375rem] leading-7 text-fg-muted">{content.body}</p>
          <p className="mt-6 text-sm text-fg-subtle">
            Have your report number?{" "}
            <Link href="/reports" className="font-semibold text-accent underline-offset-4 hover:underline">
              Find your report
            </Link>
          </p>
        </div>
        <PatientHelp message="Hello Nova Diagnostics, my report link isn't working. Could you send it again?" />
      </div>
    );
  }

  if (state.phase !== "ready") return null;
  const { data } = state;

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-8 px-4 py-12 sm:py-16">
      <ReportCard title="Your report is ready" patientName={data.patientName} testName={data.testName} reportNumber={data.reportNumber} reportDate={data.reportDate}>
        <ReportPdfButton block size="lg" label="Download report" reportNumber={data.reportNumber} getUrl={getUrl} auto={autoDownload} />
        <p className="mt-3 text-center text-sm text-fg-subtle">Opens a preview and downloads a PDF.</p>
        <p className="mt-4 flex items-start gap-2 text-sm leading-6 text-fg-subtle">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden="true" />
          This link is private to you. Please don&apos;t forward it.
        </p>
      </ReportCard>

      <PatientHelp />

      <p className="text-center text-sm text-fg-subtle">
        Want all your reports in one place?{" "}
        <Link href="/patient/login" className="font-semibold text-accent underline-offset-4 hover:underline">
          Sign in
        </Link>{" "}
        or{" "}
        <Link href="/patient/register" className="font-semibold text-accent underline-offset-4 hover:underline">
          create an account
        </Link>
      </p>
    </div>
  );
}
