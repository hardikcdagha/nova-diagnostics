"use client";

/**
 * Send report: opens after a report is published (and from a published
 * order). One place to send it on WhatsApp or email, download it with the
 * Nova letterhead, or download it without header and footer for printing on
 * the clinic's pre-printed letterhead paper.
 */

import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, CheckCircle2, Copy, Download, FileText, Mail, MessageCircle, Printer, Send } from "lucide-react";
import { Alert, Button, Card, Input, Skeleton, useFeedback } from "@/components/ds";
import { loadVisit, updateVisit, type VisitBundle } from "@/lib/lab/api";
import { buildReportPdf } from "@/lib/lab/reportPdf";
import { staffSupabase as db } from "@/lib/supabase/staffClient";
import { displayName, isStaffNumber, whatsappLink } from "@/lib/staff";
import { siteConfig } from "@/config/site";
import { sendReportOnWhatsApp, whatsappConnected } from "@/lib/whatsapp";
import { normalizeIndianMobile } from "@/lib/utils";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

type ReportRow = { id: string; report_number: string; token: string | null; status: string; file_path: string | null; patient_email: string | null; test_name: string | null; report_date: string | null };

const reportUrl = (token: string) => `https://novadiagnosticslab.com/r/?t=${token}`;
const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.trim());

function saveFile(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function openFile(blob: Blob, win: Window | null) {
  const url = URL.createObjectURL(blob);
  if (win) win.location.href = url;
  else window.open(url, "_blank");
  window.setTimeout(() => URL.revokeObjectURL(url), 120_000);
}

function SendInner() {
  const params = useSearchParams();
  const id = params.get("id") ?? "";
  const justPublished = params.get("new") === "1";
  const { toast } = useFeedback();
  const [bundle, setBundle] = useState<VisitBundle | null>(null);
  const [report, setReport] = useState<ReportRow | null>(null);
  const [centreName, setCentreName] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState<"" | "email" | "whatsapp" | "full" | "full-print" | "plain" | "plain-print">("");
  // Nova's own WhatsApp (Evolution API): true connected, false disconnected, null not set up.
  const [waConnected, setWaConnected] = useState<boolean | null | undefined>(undefined);
  const [waSent, setWaSent] = useState(false);

  const load = useCallback(async () => {
    if (!id) {
      setError("No order chosen. Open one from the worklist.");
      return;
    }
    try {
      const b = await loadVisit(id);
      setBundle(b);
      if (b.visit.report_id) {
        const { data } = await db.from("reports").select("id, report_number, token, status, file_path, patient_email, test_name, report_date").eq("id", b.visit.report_id).maybeSingle();
        const r = (data as ReportRow | null) ?? null;
        setReport(r);
        setEmail(r?.patient_email ?? b.visit.email ?? "");
      } else {
        setEmail(b.visit.email ?? "");
      }
      if (b.visit.centre_id) {
        const { data } = await db.from("lab_centres").select("name").eq("id", b.visit.centre_id).maybeSingle();
        setCentreName((data as { name: string } | null)?.name ?? null);
      }
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load this order.");
    }
  }, [id]);

  useEffect(() => {
    void Promise.resolve().then(load);
    void whatsappConnected().then(setWaConnected);
  }, [load]);

  if (error) {
    return (
      <div className="flex flex-col gap-4">
        <Button href="/admin/reports/" variant="ghost" size="sm" icon={<ArrowLeft />} className="self-start">
          Reports
        </Button>
        <Alert tone="danger">{error}</Alert>
      </div>
    );
  }
  if (!bundle) {
    return (
      <div className="flex flex-col gap-4" aria-busy="true">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }

  const v = bundle.visit;
  const name = displayName(v.patient_name);
  const fileBase = `${name} ${v.lab_no}`.replace(/[\\/:*?"<>|]+/g, " ").trim();
  const token = report && report.status !== "revoked" ? report.token : null;
  const message = report && token ? `Hello ${name}, your report from Nova Diagnostics is ready.\n\nReport No: ${report.report_number}\n\nDownload report:\n${reportUrl(token)}\n\nNova Diagnostics\n${siteConfig.displayPhone}` : "";
  const staffNo = isStaffNumber(v.mobile);
  const wa = message && v.mobile && !staffNo ? whatsappLink(v.mobile, message) : null;

  /** The published PDF, exactly as the patient gets it (with letterhead). */
  const fullPdf = async () => {
    if (!report?.file_path) throw new Error("The published PDF wasn't found.");
    const { data, error: err } = await db.storage.from("reports").download(report.file_path);
    if (err || !data) throw new Error("Couldn't fetch the PDF. Check your connection and try again.");
    return new Blob([await data.arrayBuffer()], { type: "application/pdf" });
  };

  /** The same report without header and footer, for pre-printed letterhead paper. */
  const plainPdf = async () => {
    const bytes = await buildReportPdf({
      visit: v,
      tests: bundle.tests,
      results: bundle.results,
      parameters: bundle.parameters,
      panels: bundle.panels,
      centreName,
      verifiedAt: bundle.results.map((r) => r.verified_at).filter(Boolean).sort().pop() ?? null,
      letterhead: false,
    });
    return new Blob([bytes as BlobPart], { type: "application/pdf" });
  };

  const getPdf = async (kind: "full" | "plain", print: boolean) => {
    // Open the tab now, while the click still counts, so the browser doesn't block it.
    const win = print ? window.open("", "_blank") : null;
    setBusy(print ? (`${kind}-print` as const) : kind);
    try {
      const blob = kind === "full" ? await fullPdf() : await plainPdf();
      if (print) openFile(blob, win);
      else saveFile(blob, kind === "full" ? `${fileBase}.pdf` : `${fileBase} (for letterhead paper).pdf`);
    } catch (e) {
      win?.close();
      toast({ tone: "danger", title: "Couldn't get the PDF", description: e instanceof Error ? e.message : undefined });
    } finally {
      setBusy("");
    }
  };

  const sendWhatsApp = async () => {
    if (!report) return;
    setBusy("whatsapp");
    try {
      const r = await sendReportOnWhatsApp(report.id);
      setWaSent(true);
      toast({ tone: "success", title: "Sent on WhatsApp", description: r.pdf ? "The PDF and link were sent from Nova's WhatsApp." : "The report link was sent from Nova's WhatsApp." });
    } catch (e) {
      toast({ tone: "danger", title: "WhatsApp not sent", description: e instanceof Error ? e.message : undefined });
    } finally {
      setBusy("");
    }
  };

  const sendEmail = async () => {
    if (!report || !token) return;
    const to = email.trim();
    if (!isEmail(to)) {
      toast({ tone: "warning", title: "Enter a valid email address" });
      return;
    }
    setBusy("email");
    try {
      const {
        data: { session },
      } = await db.auth.getSession();
      const res = await fetch(`${SUPABASE_URL}/functions/v1/send-report-email`, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${session?.access_token}` },
        body: JSON.stringify({ patientEmail: to, patientName: name, reportNumber: report.report_number, reportUrl: reportUrl(token), testName: report.test_name || undefined, reportDate: report.report_date || undefined }),
      });
      const json = await res.json().catch(() => ({}));
      if (!json.success) {
        toast({ tone: "danger", title: "Email not sent", description: "Please try again, or send the report on WhatsApp." });
        return;
      }
      toast({ tone: "success", title: "Email sent", description: `Report link sent to ${to}` });
      // Keep the address on the order and the report for next time.
      if (to !== (report.patient_email ?? "")) {
        await db.from("reports").update({ patient_email: to }).eq("id", report.id);
        setReport({ ...report, patient_email: to });
      }
      if (to !== (v.email ?? "")) await updateVisit(v.id, { email: to }).catch(() => undefined);
    } catch {
      toast({ tone: "danger", title: "Email not sent", description: "Check your connection and try again." });
    } finally {
      setBusy("");
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <div className="flex flex-col gap-3">
        <Button href={`/admin/lab/visit/?id=${v.id}`} variant="ghost" size="sm" icon={<ArrowLeft />} className="self-start">
          Back to order
        </Button>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-fg">Send report</h1>
          <p className="mt-1 text-fg-muted">
            <span className="font-medium text-fg">{name}</span> · Sample ID <span className="font-mono">{v.lab_no}</span>
            {report ? (
              <>
                {" "}
                · Report <span className="font-mono">{report.report_number}</span>
              </>
            ) : null}
          </p>
        </div>
      </div>

      {!report ? (
        <Alert tone="warning" title="This report isn't published yet">
          Enter the results and click Publish report on the order first.
        </Alert>
      ) : (
        <>
          {justPublished ? (
            <Alert tone="success" title="Report published">
              It&apos;s in the patient&apos;s account. Send it below.
            </Alert>
          ) : null}
          {report.status === "revoked" ? (
            <Alert tone="warning" title="The patient link is revoked">
              Issue a new link under Reports to send it again. You can still download and print it here.
            </Alert>
          ) : null}

          <div className="grid gap-4 md:grid-cols-2">
            <Card className="flex flex-col gap-4">
              <div className="flex items-start gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-full bg-surface-muted text-fg">
                  <MessageCircle className="size-5" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <h2 className="font-semibold text-fg">WhatsApp</h2>
                  <p className="text-sm text-fg-subtle">
                    {staffNo
                      ? "This order has a staff number, so it isn't sent to the patient."
                      : !v.mobile
                        ? "No mobile number on this order."
                        : waConnected
                          ? `Sends the PDF and link from Nova's WhatsApp to ${normalizeIndianMobile(v.mobile)}.`
                          : `Opens WhatsApp with the report link for ${normalizeIndianMobile(v.mobile)}.`}
                  </p>
                  {waConnected === false ? <p className="mt-1 text-xs font-medium text-warning">Nova&apos;s WhatsApp is disconnected. Use Open in WhatsApp for now.</p> : null}
                  {waSent ? <p className="mt-1 text-xs font-medium text-success">Sent on WhatsApp.</p> : null}
                </div>
              </div>
              <div className="mt-auto flex flex-wrap gap-2">
                {waConnected && report && token && v.mobile && !staffNo ? (
                  <Button icon={<Send />} loading={busy === "whatsapp"} disabled={busy !== ""} onClick={() => void sendWhatsApp()}>
                    {waSent ? "Send again" : "Send on WhatsApp"}
                  </Button>
                ) : null}
                {wa ? (
                  <Button href={wa} external variant={waConnected ? "secondary" : "primary"} icon={<MessageCircle />}>
                    Open in WhatsApp
                  </Button>
                ) : !waConnected ? (
                  <Button icon={<MessageCircle />} disabled>
                    Open in WhatsApp
                  </Button>
                ) : null}
                <Button
                  variant="secondary"
                  icon={<Copy />}
                  disabled={!message}
                  onClick={() => {
                    void navigator.clipboard.writeText(message).then(
                      () => toast({ tone: "success", title: "Message copied" }),
                      () => toast({ tone: "danger", title: "Couldn't copy" }),
                    );
                  }}
                >
                  Copy message
                </Button>
              </div>
            </Card>

            <Card className="flex flex-col gap-4">
              <div className="flex items-start gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-full bg-surface-muted text-fg">
                  <Mail className="size-5" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <h2 className="font-semibold text-fg">Email</h2>
                  <p className="text-sm text-fg-subtle">Emails the secure report link from Nova Diagnostics.</p>
                </div>
              </div>
              <form
                className="mt-auto flex flex-col gap-2 sm:flex-row"
                onSubmit={(e) => {
                  e.preventDefault();
                  void sendEmail();
                }}
              >
                <Input type="email" aria-label="Patient's email" placeholder="patient@example.com" value={email} onChange={(e) => setEmail(e.target.value)} className="sm:flex-1" />
                <Button type="submit" icon={<Mail />} loading={busy === "email"} disabled={!token}>
                  Send email
                </Button>
              </form>
            </Card>

            <Card className="flex flex-col gap-4">
              <div className="flex items-start gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-full bg-surface-muted text-fg">
                  <Download className="size-5" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <h2 className="font-semibold text-fg">Report with letterhead</h2>
                  <p className="text-sm text-fg-subtle">Exactly what the patient receives, with the Nova header and footer. Print on plain paper.</p>
                </div>
              </div>
              <div className="mt-auto flex flex-wrap gap-2">
                <Button variant="secondary" icon={<Download />} loading={busy === "full"} disabled={busy !== ""} onClick={() => void getPdf("full", false)}>
                  Download
                </Button>
                <Button variant="secondary" icon={<Printer />} loading={busy === "full-print"} disabled={busy !== ""} onClick={() => void getPdf("full", true)}>
                  Open to print
                </Button>
              </div>
            </Card>

            <Card className="flex flex-col gap-4">
              <div className="flex items-start gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-full bg-surface-muted text-fg">
                  <FileText className="size-5" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <h2 className="font-semibold text-fg">Without header and footer</h2>
                  <p className="text-sm text-fg-subtle">For the clinic&apos;s pre-printed letterhead paper. Print at Actual size (100%), not &ldquo;Fit to page&rdquo;.</p>
                </div>
              </div>
              <div className="mt-auto flex flex-wrap gap-2">
                <Button variant="secondary" icon={<Download />} loading={busy === "plain"} disabled={busy !== ""} onClick={() => void getPdf("plain", false)}>
                  Download
                </Button>
                <Button variant="secondary" icon={<Printer />} loading={busy === "plain-print"} disabled={busy !== ""} onClick={() => void getPdf("plain", true)}>
                  Open to print
                </Button>
              </div>
            </Card>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
            <p className="flex items-center gap-2 text-sm text-fg-subtle">
              <CheckCircle2 className="size-4 text-success" aria-hidden="true" />
              Also listed under Reports where you can re-send or revoke the link.
            </p>
            <Button href="/admin/reports/">Done</Button>
          </div>
        </>
      )}
    </div>
  );
}

export default function SendReportPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full" />}>
      <SendInner />
    </Suspense>
  );
}
