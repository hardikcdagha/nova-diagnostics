"use client";

/**
 * Send report: opens after a report is published (and from a published
 * order). One place to send it on WhatsApp or email, download it with the
 * Nova letterhead, or download it without header and footer for printing on
 * the clinic's pre-printed letterhead paper.
 */

import { formatDateOnly } from "@/lib/format";
import { Suspense, useCallback, useEffect, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, CheckCircle2, Copy, Download, ExternalLink, FileText, Mail, MessageCircle, Printer, Send } from "lucide-react";
import { Alert, Badge, Button, Card, IconButton, Input, Skeleton, useFeedback } from "@/components/ds";
import { loadVisit, updateVisit, type VisitBundle } from "@/lib/lab/api";
import { buildReportPdf } from "@/lib/lab/reportPdf";
import { staffSupabase as db } from "@/lib/supabase/staffClient";
import { displayName, isStaffNumber, staffNumberOwner, whatsappLink } from "@/lib/staff";
import { reportUrl, reportDownloadUrl } from "@/lib/reportLinks";
import { siteConfig } from "@/config/site";
import { sendReportOnWhatsApp, whatsappConnected } from "@/lib/whatsapp";
import { isValidIndianMobile, normalizeIndianMobile } from "@/lib/utils";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

type ReportRow = { id: string; report_number: string; token: string | null; status: string; file_path: string | null; patient_email: string | null; test_name: string | null; report_date: string | null };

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
  /** Staff chose to send to a lab or leadership number anyway. */
  const [staffOverride, setStaffOverride] = useState(false);
  /** A number typed here when the order has none (e.g. the lab's own). Used for this message only, never saved. */
  const [waTo, setWaTo] = useState("");

  const load = useCallback(async () => {
    if (!id) {
      setError("No order chosen. Open one from the worklist.");
      return;
    }
    try {
      const b = await loadVisit(id);
      // Load the report before showing the page, so it doesn't flash "Not published".
      let r: ReportRow | null = null;
      if (b.visit.report_id) {
        const { data } = await db.from("reports").select("id, report_number, token, status, file_path, patient_email, test_name, report_date").eq("id", b.visit.report_id).maybeSingle();
        r = (data as ReportRow | null) ?? null;
      }
      setReport(r);
      setEmail(r?.patient_email ?? b.visit.email ?? "");
      setBundle(b);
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
          Reports and Orders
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
  const message = report && token ? `Hello ${name}, your report from Nova Diagnostics is ready.\n\nReport No: ${report.report_number}\n\nDownload report:\n${reportDownloadUrl(token)}\n\nNova Diagnostics\n${siteConfig.displayPhone}` : "";
  const staffNo = isStaffNumber(v.mobile, v.patient_name) && !staffOverride;
  const staffOwner = staffNumberOwner(v.mobile);
  const typedNo = !v.mobile && isValidIndianMobile(waTo) ? normalizeIndianMobile(waTo) : "";
  const wa = !message ? null : v.mobile ? (!staffNo ? whatsappLink(v.mobile, message) : null) : typedNo ? whatsappLink(typedNo, message) : null;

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
      const r = await sendReportOnWhatsApp(report.id, v.mobile ? undefined : typedNo);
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
      const res = await fetch(`${process.env.NEXT_PUBLIC_CRM_BUILD === "1" ? "" : SUPABASE_URL}/functions/v1/send-report-email`, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${session?.access_token}` },
        body: JSON.stringify({ patientEmail: to, patientName: name, reportNumber: report.report_number, reportUrl: reportUrl(token), testName: report.test_name || undefined, reportDate: v.visit_date }),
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

  const copyMessage = () => {
    void navigator.clipboard.writeText(message).then(
      () => toast({ tone: "success", title: "Message copied" }),
      () => toast({ tone: "danger", title: "Couldn't copy" }),
    );
  };
  const mobile = v.mobile ? normalizeIndianMobile(v.mobile) : "";
  const reportDate = formatDateOnly(v.visit_date);
  const canSendWa = Boolean(waConnected && report && token && (v.mobile ? !staffNo : typedNo));

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <Button href={`/admin/lab/visit/?id=${v.id}`} variant="ghost" size="sm" icon={<ArrowLeft />} className="-ml-3 self-start">
        Back to order
      </Button>

      <Card className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <span aria-hidden="true" className="grid size-12 shrink-0 place-items-center rounded-full bg-teal-50 text-base font-semibold text-teal-800">
          {initials(name)}
        </span>
        <div className="min-w-48 flex-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-fg-subtle">Send report</p>
          <h1 className="truncate text-xl font-semibold tracking-tight text-fg">{name}</h1>
          <dl className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-fg-muted">
            <Meta label="Sample ID" value={v.lab_no} mono />
            {report ? <Meta label="Report" value={report.report_number} mono /> : null}
            {report?.test_name ? <Meta label="Tests" value={report.test_name} /> : null}
            {reportDate ? <Meta label="Date" value={reportDate} /> : null}
          </dl>
        </div>
        {report ? (
          report.status === "revoked" ? (
            <Badge tone="danger" dot>
              Link revoked
            </Badge>
          ) : (
            <Badge tone="success" dot>
              Published
            </Badge>
          )
        ) : (
          <Badge tone="warning" dot>
            Not published
          </Badge>
        )}
      </Card>

      {!report ? (
        <Alert tone="warning" title="This report isn't published yet">
          Enter the results and click Publish report on the order first.
        </Alert>
      ) : (
        <>
          {justPublished ? (
            <Alert tone="success" title="Report published">
              {report.patient_email
                ? `Report delivery address — ${report.patient_email}. You can also send a link below.`
                : "You can send a link, download the report or print it below."}
            </Alert>
          ) : null}
          {report.status === "revoked" ? (
            <Alert tone="warning" title="The patient link is revoked">
              Issue a new link under Reports and Orders to send it again. You can still download and print it here.
            </Alert>
          ) : null}

          <section className="flex flex-col gap-2" aria-labelledby="send-heading">
            <h2 id="send-heading" className="px-1 text-sm font-semibold text-fg-muted">
              Send to patient
            </h2>
            <Card padded={false} className="divide-y divide-line overflow-hidden">
              <Row
                icon={<MessageCircle />}
                iconClass="bg-[#e7f7ee] text-[#128c4a]"
                title="WhatsApp"
                status={waSent ? <Badge tone="success">Sent</Badge> : null}
                detail={
                  staffNo ? (
                    <>
                      {staffOwner === "the lab" ? "This is Nova's lab number" : `This is ${staffOwner}'s number`}, not the patient&apos;s. Send only if
                      this report is meant for that number.
                    </>
                  ) : !v.mobile ? (
                    <span className="text-fg-subtle">
                      No mobile on this order. Type any number; it isn&apos;t saved.{waConnected ? " Sends the PDF and link from Nova's WhatsApp." : ""}
                    </span>
                  ) : (
                    <>
                      <span className="font-mono text-fg">{mobile}</span>
                      <span className="text-fg-subtle"> · {waConnected ? "PDF and link from Nova's WhatsApp" : "Opens WhatsApp with the report link"}</span>
                    </>
                  )
                }
                note={waConnected === false ? <span className="text-warning">Nova&apos;s WhatsApp is disconnected. Use Open in WhatsApp for now.</span> : null}
              >
                {!v.mobile ? (
                  <Input
                    type="tel"
                    inputMode="numeric"
                    aria-label="Mobile to send to"
                    placeholder="Mobile to send to"
                    value={waTo}
                    onChange={(e) => setWaTo(e.target.value)}
                    className="min-w-0 flex-1 sm:w-44"
                  />
                ) : null}
                {!v.mobile && !wa ? (
                  <Button icon={waConnected ? <Send /> : <MessageCircle />} disabled title={message ? "Type a 10-digit mobile first" : undefined}>
                    {waConnected ? "Send" : "Open in WhatsApp"}
                  </Button>
                ) : null}
                {staffNo && message ? (
                  <Button variant="secondary" onClick={() => setStaffOverride(true)}>
                    Send anyway
                  </Button>
                ) : null}
                {canSendWa ? (
                  <Button icon={<Send />} loading={busy === "whatsapp"} disabled={busy !== ""} onClick={() => void sendWhatsApp()}>
                    {waSent ? "Send again" : "Send"}
                  </Button>
                ) : wa ? (
                  <Button href={wa} external icon={<MessageCircle />}>
                    Open in WhatsApp
                  </Button>
                ) : null}
                {canSendWa && wa ? (
                  <Button href={wa} external variant="secondary" aria-label="Open in WhatsApp" title="Open in WhatsApp" className="px-3">
                    <ExternalLink className="size-[1.125rem]" aria-hidden="true" />
                  </Button>
                ) : null}
                <IconButton variant="secondary" label="Copy message" icon={<Copy />} disabled={!message} onClick={copyMessage} />
              </Row>

              <Row icon={<Mail />} iconClass="bg-info-soft text-info" title="Email" detail={<span className="text-fg-subtle">Sends the secure report link</span>}>
                <form
                  className="flex w-full gap-2 sm:w-auto"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void sendEmail();
                  }}
                >
                  <Input type="email" aria-label="Patient's email" placeholder="patient@example.com" value={email} onChange={(e) => setEmail(e.target.value)} className="min-w-0 flex-1 sm:w-64" />
                  <Button type="submit" variant="secondary" icon={<Send />} loading={busy === "email"} disabled={!token || busy !== ""}>
                    Send
                  </Button>
                </form>
              </Row>
            </Card>
          </section>

          <section className="flex flex-col gap-2" aria-labelledby="pdf-heading">
            <h2 id="pdf-heading" className="px-1 text-sm font-semibold text-fg-muted">
              Download or print
            </h2>
            <Card padded={false} className="divide-y divide-line overflow-hidden">
              <Row icon={<FileText />} iconClass="bg-teal-50 text-teal-800" title="With Nova letterhead" detail={<span className="text-fg-subtle">What the patient receives. Print on plain paper.</span>}>
                <PdfActions kind="full" busy={busy} onGet={getPdf} />
              </Row>
              <Row
                icon={<FileText />}
                iconClass="bg-surface-muted text-fg-muted"
                title="Without header and footer"
                detail={<span className="text-fg-subtle">For pre-printed letterhead paper. Print at Actual size (100%).</span>}
              >
                <PdfActions kind="plain" busy={busy} onGet={getPdf} />
              </Row>
            </Card>
          </section>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <p className="flex items-center gap-2 text-sm text-fg-subtle">
              <CheckCircle2 className="size-4 text-success" aria-hidden="true" />
              Also under Reports and Orders, where you can re-send or revoke the link.
            </p>
            <Button href="/admin/reports/">Done</Button>
          </div>
        </>
      )}
    </div>
  );
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase() || "?";
}

function Meta({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex gap-1.5">
      <dt className="text-fg-subtle">{label}</dt>
      <dd className={mono ? "font-mono text-fg" : "text-fg"}>{value}</dd>
    </div>
  );
}

/** One line in a grouped list: icon, title and detail on the left, actions on the right. */
function Row({
  icon,
  iconClass,
  title,
  status,
  detail,
  note,
  children,
}: {
  icon: ReactNode;
  iconClass: string;
  title: string;
  status?: ReactNode;
  detail?: ReactNode;
  note?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:p-5">
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <span aria-hidden="true" className={`grid size-10 shrink-0 place-items-center rounded-md [&_svg]:size-5 ${iconClass}`}>
          {icon}
        </span>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="font-semibold text-fg">{title}</h3>
            {status}
          </div>
          {detail ? <p className="mt-0.5 text-sm">{detail}</p> : null}
          {note ? <p className="mt-1 text-xs font-medium">{note}</p> : null}
        </div>
      </div>
      {children ? <div className="flex shrink-0 flex-wrap items-center gap-2 sm:justify-end">{children}</div> : null}
    </div>
  );
}

function PdfActions({ kind, busy, onGet }: { kind: "full" | "plain"; busy: string; onGet: (kind: "full" | "plain", print: boolean) => Promise<void> }) {
  return (
    <>
      <Button variant="secondary" icon={<Download />} loading={busy === kind} disabled={busy !== ""} onClick={() => void onGet(kind, false)}>
        Download
      </Button>
      <Button variant="secondary" icon={<Printer />} loading={busy === `${kind}-print`} disabled={busy !== ""} onClick={() => void onGet(kind, true)}>
        Print
      </Button>
    </>
  );
}

export default function SendReportPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full" />}>
      <SendInner />
    </Suspense>
  );
}
