"use client";

import { Suspense, useCallback, useEffect, useMemo, useState, type KeyboardEvent } from "react";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Link2,
  Link2Off,
  Mail,
  MessageCircle,
  RefreshCw,
  Search,
  Send,
  Trash2,
  Upload,
  XCircle,
} from "lucide-react";
import {
  Alert,
  Badge,
  Button,
  Card,
  DetailList,
  Drawer,
  EmptyState,
  Segmented,
  Skeleton,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  useFeedback,
} from "@/components/ds";
import { useStaff } from "@/components/admin/AdminLayoutShell";
import { OrdersReportsHeader } from "@/components/lab/OrdersReportsHeader";
import { siteConfig } from "@/config/site";
import { formatDateOnly, formatDateTimeIST } from "@/lib/format";
import { REPORT_LIST_COLUMNS, displayName, isStaffNumber, last10, reportStatusLabel, statusTone, todayIST, whatsappLink } from "@/lib/staff";
import { staffSupabase as supabase } from "@/lib/supabase/staffClient";
import type { Report } from "@/lib/supabase/types";
import { cn } from "@/lib/utils";
import { labNoInPath, matchesLabNo, mayBeLabNo } from "@/lib/lab/labNo";
import { removeReportFiles } from "@/lib/lab/api";
import { rupees } from "@/lib/lab/logic";
import { sendReportOnWhatsApp, whatsappConnected } from "@/lib/whatsapp";
import { openPage } from "@/lib/lab/openPage";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const PAGE_SIZE = 25;

type Range = "all" | "today" | "7" | "30";
type Show = "all" | "unfinished" | "complete";

/**
 * An order made in Nova Lab whose report isn't released yet (not published, not cancelled).
 * It sits in this list beside the released reports so staff can come back and finish it.
 */
type OpenOrder = {
  id: string;
  lab_no: string;
  visit_date: string;
  patient_name: string;
  mobile: string | null;
  email: string | null;
  priority: "routine" | "urgent";
  created_at: string;
  lab_visit_tests: Array<{ test_name: string; status: string }>;
  lab_results: Array<{ status: string }>;
};
const OPEN_ORDER_COLUMNS = "id, lab_no, visit_date, patient_name, mobile, email, priority, created_at, lab_visit_tests(test_name, status), lab_results(status)";

/** One line of the list: a released report, or an order still being worked on. */
type Row = { kind: "report"; id: string; at: string; r: Report } | { kind: "order"; id: string; at: string; o: OpenOrder };

type Progress = "pending" | "in_progress" | "verify" | "publish" | "complete";
const PROGRESS: Record<Progress, { label: string; tone: "warning" | "info" | "accent" | "success" }> = {
  pending: { label: "Pending", tone: "warning" },
  in_progress: { label: "In progress", tone: "warning" },
  verify: { label: "To verify", tone: "info" },
  publish: { label: "Ready to publish", tone: "accent" },
  complete: { label: "Complete", tone: "success" },
};

/** How far an unfinished order has got: no results yet, some entered, all entered but not verified, or ready to publish. */
function progressOf(o: OpenOrder): Progress {
  const rs = o.lab_results;
  const entered = rs.filter((r) => r.status !== "pending").length;
  if (rs.length === 0 || entered === 0) return "pending";
  if (entered < rs.length) return "in_progress";
  if (rs.some((r) => r.status !== "verified")) return "verify";
  return "publish";
}
const orderTests = (o: OpenOrder) =>
  o.lab_visit_tests
    .filter((t) => t.status !== "cancelled")
    .map((t) => t.test_name)
    .join(", ");
const resultsDone = (o: OpenOrder) => `${o.lab_results.filter((r) => r.status !== "pending").length}/${o.lab_results.length}`;

// Issues a new share link. Replaces the old token (old links stop working)
// and sets the report back to "ready", which restores access if it was revoked.
async function generateNewToken(reportId: string) {
  const buf = new Uint8Array(40);
  crypto.getRandomValues(buf);
  const raw = btoa(String.fromCharCode(...buf)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
  const hashBuf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw));
  const hash = Array.from(new Uint8Array(hashBuf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  const { error } = await supabase
    .from("reports")
    .update({ token_hash: hash, token: raw, revoked_at: null, status: "ready" })
    .eq("id", reportId);

  if (error) throw error;
  return raw;
}

/** The lab number of a report made in Nova Lab (stored as <report no>/<lab no>.pdf), or null for an upload. */
const labNoOf = labNoInPath;

const timeIST = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", hour12: true });

const reportUrl = (token: string) => `https://novadiagnosticslab.com/r/?t=${token}`;

const buildMessage = (r: Report, token: string) =>
  `Hello ${displayName(r.patient_name)}, your report from Nova Diagnostics is ready.\n\nReport No: ${r.report_number}\n\nDownload report:\n${reportUrl(token)}\n\nNova Diagnostics\n${siteConfig.displayPhone}`;

/** Calendar day in India (YYYY-MM-DD) for a timestamp. */
const istDay = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(iso));

function daysAgoIso(days: number) {
  return new Date(Date.now() - days * 86_400_000).toISOString();
}

function AdminReportsContent() {
  const searchParams = useSearchParams();
  // Which report is open lives here, not in the address, so coming back to this screen
  // later never reopens the last one. A link with ?id= (from Patients, Activity, Home or
  // an upload) opens that report once, and the id is then taken out of the address.
  const linkedId = searchParams.get("id");
  const [selectedId, setSelectedId] = useState<string | null>(linkedId);
  useEffect(() => {
    if (!linkedId) return;
    void Promise.resolve().then(() => setSelectedId(linkedId));
    const url = new URL(window.location.href);
    url.searchParams.delete("id");
    window.history.replaceState(null, "", `${url.pathname}${url.search}`);
  }, [linkedId]);
  const { toast, confirm } = useFeedback();
  const { canEdit } = useStaff();

  const [reports, setReports] = useState<Report[]>([]);
  const [orderByLabNo, setOrderByLabNo] = useState<Record<string, { id: string; amount: number | null; balance: number | null }>>({});
  const [openOrders, setOpenOrders] = useState<OpenOrder[]>([]);
  const [openBills, setOpenBills] = useState<Record<string, { amount: number; balance: number }>>({});
  const [ordersError, setOrdersError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [query, setQuery] = useState(searchParams.get("q") ?? "");
  const [range, setRange] = useState<Range>("all");
  const [show, setShow] = useState<Show>("all");
  const [page, setPage] = useState(0);

  // Per-report state. The plaintext token is fetched only for the open report.
  const [storedToken, setStoredToken] = useState<string | null>(null);
  const [newToken, setNewToken] = useState<string | null>(null);
  const activeTokenRaw = newToken ?? storedToken;
  const [showMessage, setShowMessage] = useState(false);
  const [busy, setBusy] = useState<"link" | "revoke" | "pdf" | "email" | "whatsapp" | "delete" | null>(null);
  // Nova's own WhatsApp (Evolution API): true connected, false disconnected, null not set up.
  const [waConnected, setWaConnected] = useState<boolean | null>(null);
  useEffect(() => {
    void whatsappConnected().then(setWaConnected);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase.from("reports").select(REPORT_LIST_COLUMNS).order("created_at", { ascending: false });
    if (error) {
      setLoadError("Couldn't load reports. Check your connection and refresh.");
    } else {
      setLoadError(null);
      const list = (data ?? []) as unknown as Report[];
      setReports(list);
      // Reports made in Nova Lab are stored as <report no>/<lab no>.pdf: find their orders.
      const labNos = [...new Set(list.map((r) => labNoOf(r.file_path)).filter(Boolean) as string[])];
      const map: Record<string, { id: string; amount: number | null; balance: number | null }> = {};
      for (let i = 0; i < labNos.length; i += 200) {
        const { data: visits } = await supabase.from("lab_visits").select("id, lab_no").in("lab_no", labNos.slice(i, i + 200));
        const list2 = (visits ?? []) as Array<{ id: string; lab_no: string }>;
        for (const v of list2) map[v.lab_no] = { id: v.id, amount: null, balance: null };
        // Bill total and balance for each order.
        const { data: bills } = await supabase.from("lab_invoice_balances").select("visit_id, total_inr, balance_inr").in("visit_id", list2.map((v) => v.id));
        const byVisit = new Map(((bills ?? []) as Array<{ visit_id: string; total_inr: number; balance_inr: number }>).map((b) => [b.visit_id, b]));
        for (const v of list2) {
          const b = byVisit.get(v.id);
          if (b) map[v.lab_no] = { id: v.id, amount: Number(b.total_inr), balance: Math.max(0, Number(b.balance_inr)) };
        }
      }
      setOrderByLabNo(map);
    }
    // Orders whose report isn't released yet, so they can be finished later.
    try {
      const open: OpenOrder[] = [];
      for (let from = 0; ; from += 1000) {
        const { data: chunk, error: openError } = await supabase
          .from("lab_visits")
          .select(OPEN_ORDER_COLUMNS)
          .not("status", "in", "(published,cancelled)")
          .order("created_at", { ascending: false })
          .range(from, from + 999);
        if (openError) throw openError;
        open.push(...((chunk ?? []) as unknown as OpenOrder[]));
        if (!chunk || chunk.length < 1000) break;
      }
      const bills: Record<string, { amount: number; balance: number }> = {};
      for (let i = 0; i < open.length; i += 200) {
        const { data: b, error: billError } = await supabase
          .from("lab_invoice_balances")
          .select("visit_id, total_inr, balance_inr")
          .in("visit_id", open.slice(i, i + 200).map((o) => o.id));
        if (billError) throw billError;
        for (const x of (b ?? []) as Array<{ visit_id: string; total_inr: number; balance_inr: number }>) bills[x.visit_id] = { amount: Number(x.total_inr), balance: Math.max(0, Number(x.balance_inr)) };
      }
      setOpenOrders(open);
      setOpenBills(bills);
      setOrdersError(null);
    } catch {
      setOrdersError("Couldn't load the unfinished orders. Released reports are shown. Refresh to try again.");
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void Promise.resolve().then(() => load());
  }, [load]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      await Promise.resolve();
      if (cancelled) return;
      setNewToken(null);
      setStoredToken(null);
      setShowMessage(false);
      if (!selectedId) return;
      const { data } = await supabase.from("reports").select("token").eq("id", selectedId).maybeSingle();
      if (!cancelled) setStoredToken((data as { token: string | null } | null)?.token ?? null);
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedId]);

  const selected = useMemo(() => reports.find((r) => r.id === selectedId) ?? null, [reports, selectedId]);
  // A revoked report's old link no longer works, so never offer it for sharing.
  const activeToken = selected?.status === "revoked" ? null : activeTokenRaw;

  // Same mobile and test uploaded more than once on the same day.
  const duplicates = useMemo(() => {
    // Same mobile, test and day. Reports without a mobile are matched by name instead.
    const keyOf = (r: Report) => `${last10(r.patient_mobile) || `name:${(r.patient_name ?? "").trim().toLowerCase()}`}|${(r.test_name ?? "").trim().toLowerCase()}|${istDay(r.created_at)}`;
    const seen = new Map<string, number>();
    for (const r of reports) seen.set(keyOf(r), (seen.get(keyOf(r)) ?? 0) + 1);
    return new Set(reports.filter((r) => (seen.get(keyOf(r)) ?? 0) > 1).map((r) => r.id));
  }, [reports]);

  // Released reports and unfinished orders together, newest first.
  const rows = useMemo<Row[]>(
    () =>
      [
        ...reports.map((r): Row => ({ kind: "report", id: r.id, at: r.created_at, r })),
        ...openOrders.map((o): Row => ({ kind: "order", id: `order:${o.id}`, at: o.created_at, o })),
      ].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0)),
    [reports, openOrders],
  );

  const inRange = useMemo(() => {
    const q = query.trim().toLowerCase();
    const since = range === "today" ? `${todayIST()}T00:00:00+05:30` : range === "7" ? daysAgoIso(7) : range === "30" ? daysAgoIso(30) : null;
    const sinceMs = since ? new Date(since).getTime() : null;
    const isWanted = (row: Row) => matchesLabNo(row.kind === "report" ? labNoOf(row.r.file_path) : row.o.lab_no, q);
    const found = rows.filter((row) => {
      if (sinceMs && new Date(row.at).getTime() < sinceMs) return false;
      if (!q || isWanted(row)) return true;
      const text =
        row.kind === "report"
          ? `${labNoOf(row.r.file_path) ?? ""} ${row.r.patient_name} ${row.r.report_number} ${row.r.test_name} ${row.r.patient_mobile} ${row.r.patient_email ?? ""}`
          : `${row.o.lab_no} ${row.o.patient_name} ${orderTests(row.o)} ${row.o.mobile ?? ""} ${row.o.email ?? ""}`;
      return text.toLowerCase().includes(q);
    });
    // Typing a lab number, or just its digits, puts that order first.
    return mayBeLabNo(q) ? [...found.filter(isWanted), ...found.filter((row) => !isWanted(row))] : found;
  }, [rows, query, range]);
  const unfinishedCount = inRange.filter((row) => row.kind === "order").length;
  const filtered = show === "all" ? inRange : inRange.filter((row) => (show === "unfinished" ? row.kind === "order" : row.kind === "report"));

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount - 1);
  const pageRows = filtered.slice(currentPage * PAGE_SIZE, currentPage * PAGE_SIZE + PAGE_SIZE);

  // An unfinished order opens for result entry. A Nova Lab report opens its order (results and
  // bill); an uploaded EzyReports PDF opens its panel.
  const openRow = (row: Row) => {
    if (row.kind === "order") openPage(`/admin/lab/visit/?id=${row.o.id}`);
    else openReport(row.id);
  };
  const openReport = (id: string) => {
    const r = reports.find((x) => x.id === id);
    const visitId = r ? orderByLabNo[labNoOf(r.file_path) ?? ""]?.id : undefined;
    if (visitId) openPage(`/admin/lab/visit/?id=${visitId}`);
    else setSelectedId(id);
  };
  const closeReport = useCallback(() => setSelectedId(null), []);

  /* ---------- Actions ---------- */

  const copyMessage = async () => {
    if (!selected || !activeToken) return;
    try {
      await navigator.clipboard.writeText(buildMessage(selected, activeToken));
      toast({ tone: "success", title: "Message copied", description: "Paste it into WhatsApp." });
    } catch {
      toast({ tone: "danger", title: "Couldn't copy", description: "Use Open in WhatsApp instead." });
    }
  };

  const regenerateLink = async () => {
    if (!selected) return;
    const ok = await confirm({
      title: activeToken ? "Issue a new link?" : selected.status === "revoked" ? "Restore access with a new link?" : "Create a share link?",
      description:
        selected.status === "revoked"
          ? "This report is revoked. A new link will let the patient open it again."
          : activeToken
            ? "The current link will stop working immediately. Send the new one to the patient."
            : "A new secure link will be created for this report.",
      confirmLabel: selected.status === "revoked" ? "Restore access" : activeToken ? "Issue new link" : "Create link",
    });
    if (!ok) return;
    setBusy("link");
    try {
      const token = await generateNewToken(selected.id);
      setNewToken(token);
      setShowMessage(true);
      await load();
      toast({ tone: "success", title: "New link ready", description: "Copy the message or open WhatsApp to send it." });
    } catch {
      toast({ tone: "danger", title: "No new link issued", description: "The previous link is unchanged. Please try again." });
    }
    setBusy(null);
  };

  const revokeReport = async () => {
    if (!selected) return;
    const ok = await confirm({
      title: "Revoke this report link?",
      description: `${displayName(selected.patient_name)} won't be able to open or download ${selected.report_number} until you issue a new link.`,
      confirmLabel: "Revoke link",
      tone: "danger",
    });
    if (!ok) return;
    setBusy("revoke");
    const { error } = await supabase.from("reports").update({ status: "revoked", revoked_at: new Date().toISOString(), token: null }).eq("id", selected.id);
    if (error) {
      toast({ tone: "danger", title: "Not revoked", description: "The patient can still open the link. Please try again." });
    } else {
      setStoredToken(null);
      setNewToken(null);
      await load();
      toast({ tone: "success", title: "Link revoked" });
    }
    setBusy(null);
  };

  const sendEmail = async () => {
    if (!selected?.patient_email || !activeToken) return;
    setBusy("email");
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const res = await fetch(`${SUPABASE_URL}/functions/v1/send-report-email`, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${session?.access_token}` },
        body: JSON.stringify({
          patientEmail: selected.patient_email,
          patientName: displayName(selected.patient_name),
          reportNumber: selected.report_number,
          reportUrl: reportUrl(activeToken),
          testName: selected.test_name || undefined,
          reportDate: selected.report_date || undefined,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (json.success) toast({ tone: "success", title: "Email sent", description: `Report link sent to ${selected.patient_email}` });
      else toast({ tone: "danger", title: "Email not sent", description: "Please try again, or send the link on WhatsApp." });
    } catch {
      toast({ tone: "danger", title: "Email not sent", description: "Check your connection and try again." });
    }
    setBusy(null);
  };

  const openPdf = async () => {
    if (!selected) return;
    // Open the tab now, while the click still counts, so browsers don't block it.
    const win = window.open("", "_blank");
    setBusy("pdf");
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const res = await fetch(`${SUPABASE_URL}/functions/v1/fallback-report-lookup`, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${session?.access_token}` },
        body: JSON.stringify({ reportNumber: selected.report_number, mobile: selected.patient_mobile }),
      });
      const json = await res.json().catch(() => ({}));
      if (json.signedUrl) {
        if (win) {
          win.opener = null;
          win.location.href = json.signedUrl;
        } else {
          window.open(json.signedUrl, "_blank", "noopener,noreferrer");
        }
      } else {
        win?.close();
        toast({
          tone: "danger",
          title: "Couldn't open the PDF",
          description: selected.status === "revoked" ? "This report is revoked. Issue a new link to restore access first." : "Please try again.",
        });
      }
    } catch {
      win?.close();
      toast({ tone: "danger", title: "Couldn't open the PDF", description: "Check your connection and try again." });
    }
    setBusy(null);
  };

  const deleteReport = async () => {
    if (!selected) return;
    const ok = await confirm({
      title: `Delete ${selected.report_number}?`,
      description: `The report for ${displayName(selected.patient_name)} and its PDF will be permanently deleted, and the patient's link will stop working. This can't be undone. To stop access only, revoke the link instead.`,
      confirmLabel: "Delete permanently",
      tone: "danger",
    });
    if (!ok) return;
    setBusy("delete");
    // Delete the record first so a failure never leaves a record without its file.
    const { error } = await supabase.from("reports").delete().eq("id", selected.id);
    if (error) {
      toast({ tone: "danger", title: "Not deleted", description: "Please try again." });
      setBusy(null);
      return;
    }
    let fileLeft = false;
    if (selected.file_path) {
      const { error: removeError } = await removeReportFiles([selected.file_path]);
      fileLeft = Boolean(removeError);
      if (removeError) console.error("Report PDF not removed", selected.file_path, removeError.message);
    }
    setBusy(null);
    closeReport();
    await load();
    toast(
      fileLeft
        ? { tone: "warning", title: "Report deleted, PDF still stored", description: "The record is gone and the link no longer works, but the PDF file couldn't be removed from storage." }
        : { tone: "success", title: "Report deleted" },
    );
  };

  /* ---------- Render ---------- */

  const staffNo = selected ? isStaffNumber(selected.patient_mobile, selected.patient_name) : false;
  const wa = selected && activeToken && !staffNo ? whatsappLink(selected.patient_mobile, buildMessage(selected, activeToken)) : null;

  return (
    <div className="flex flex-col gap-6">
      <OrdersReportsHeader
        active="reports"
        actions={
          <>
            <Button variant="secondary" size="sm" icon={<RefreshCw />} onClick={() => void load()} loading={loading}>
              Refresh
            </Button>
            <Button href="/admin/reports/upload" size="sm" icon={<Upload />}>
              Upload a report
            </Button>
          </>
        }
      />

      {loadError ? <Alert tone="danger">{loadError}</Alert> : null}
      {ordersError ? <Alert tone="warning">{ordersError}</Alert> : null}

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="relative lg:w-96">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(0);
            }}
            aria-label="Search reports and orders"
            placeholder="Lab no., name, mobile, report no. or test"
            className="h-10 w-full rounded-md border border-line-input bg-surface pl-9 pr-3 text-sm text-fg shadow-xs outline-none placeholder:text-fg-subtle focus:border-focus focus:shadow-focus"
          />
        </div>
        <Segmented<Range>
          label="Date"
          value={range}
          onChange={(v) => {
            setRange(v);
            setPage(0);
          }}
          options={[
            { value: "all", label: "All time" },
            { value: "today", label: "Today" },
            { value: "7", label: "7 days" },
            { value: "30", label: "30 days" },
          ]}
        />
        <Segmented<Show>
          label="Status"
          value={show}
          onChange={(v) => {
            setShow(v);
            setPage(0);
          }}
          options={[
            { value: "all", label: "All" },
            { value: "unfinished", label: "Unfinished", count: unfinishedCount },
            { value: "complete", label: "Complete" },
          ]}
        />
      </div>

      <Card padded={false} className="overflow-hidden">
        {loading && rows.length === 0 ? (
          <div className="flex flex-col gap-3 p-6">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={<FileText />}
            title={
              loadError
                ? "Reports couldn't be loaded"
                : query || range !== "all"
                  ? "Nothing matches"
                  : show === "unfinished"
                    ? "No unfinished orders"
                    : show === "complete"
                      ? "No reports yet"
                      : "No reports or orders yet"
            }
            description={query || range !== "all" ? "Try clearing the search or filters." : show === "unfinished" ? "Every order's report has been released." : undefined}
            action={!query && range === "all" && !loadError && show !== "unfinished" ? <Button href="/admin/reports/upload">Upload a report</Button> : undefined}
          />
        ) : (
          <>
            <div className="hidden md:block">
              <Table>
                <THead>
                  <tr>
                    <TH>Lab no.</TH>
                    <TH>Patient</TH>
                    <TH>Tests</TH>
                    <TH>Status</TH>
                    <TH>Report no.</TH>
                    <TH>Date</TH>
                    <TH className="text-right">Amount</TH>
                    <TH className="text-right">Balance</TH>
                  </tr>
                </THead>
                <TBody>
                  {pageRows.map((row) => {
                    const keyOpen = (e: KeyboardEvent<HTMLTableRowElement>) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        openRow(row);
                      }
                    };
                    if (row.kind === "order") {
                      const o = row.o;
                      const stage = progressOf(o);
                      const bill = openBills[o.id];
                      const staffNo = isStaffNumber(o.mobile ?? "", o.patient_name);
                      return (
                        <TR key={row.id} interactive tabIndex={0} onClick={() => openRow(row)} onKeyDown={keyOpen} aria-label={`Open order ${o.lab_no} to enter results`}>
                          <TD className="whitespace-nowrap font-mono text-sm font-semibold text-fg">
                            {o.lab_no}
                            {o.priority === "urgent" ? (
                              <Badge tone="danger" className="ml-2">
                                Urgent
                              </Badge>
                            ) : null}
                          </TD>
                          <TD className="max-w-[14rem]">
                            <p className="truncate font-medium">{displayName(o.patient_name)}</p>
                            <p className={cn("tabular text-xs", staffNo ? "font-medium text-warning" : "text-fg-subtle")}>
                              {o.mobile ?? ""}
                              {staffNo ? " · lab number" : ""}
                            </p>
                          </TD>
                          <TD className="max-w-[16rem]">
                            <p className="truncate text-fg-muted">{orderTests(o)}</p>
                          </TD>
                          <TD className="whitespace-nowrap">
                            <Badge tone={PROGRESS[stage].tone} dot>
                              {PROGRESS[stage].label}
                            </Badge>
                            {o.lab_results.length ? <p className="mt-0.5 text-xs text-fg-subtle">{resultsDone(o)} results</p> : null}
                          </TD>
                          <TD className="whitespace-nowrap text-xs text-fg-subtle">Not released</TD>
                          <TD className="whitespace-nowrap text-fg-muted">
                            {formatDateOnly(o.visit_date)}
                            <p className="text-xs text-fg-subtle">{timeIST(o.created_at)}</p>
                          </TD>
                          <TD className="tabular whitespace-nowrap text-right text-fg-muted">{bill ? rupees(bill.amount) : "-"}</TD>
                          <TD className={cn("tabular whitespace-nowrap text-right", bill?.balance ? "font-semibold text-danger" : "text-fg-subtle")}>{bill ? rupees(bill.balance) : "-"}</TD>
                        </TR>
                      );
                    }
                    const r = row.r;
                    const dup = duplicates.has(r.id);
                    const staffNo = isStaffNumber(r.patient_mobile, r.patient_name);
                    const labNo = labNoOf(r.file_path);
                    const order = labNo ? orderByLabNo[labNo] : undefined;
                    return (
                      <TR key={row.id} interactive selected={r.id === selectedId} tabIndex={0} onClick={() => openRow(row)} onKeyDown={keyOpen} aria-label={`Open report ${r.report_number}`}>
                        <TD className="whitespace-nowrap font-mono text-sm font-semibold text-fg">{labNo ?? <span className="font-sans text-xs font-normal text-fg-subtle">Uploaded</span>}</TD>
                        <TD className="max-w-[14rem]">
                          <p className="truncate font-medium">{displayName(r.patient_name)}</p>
                          <p className={cn("tabular text-xs", staffNo ? "font-medium text-warning" : "text-fg-subtle")}>
                            {r.patient_mobile}
                            {staffNo ? " · lab number" : ""}
                          </p>
                        </TD>
                        <TD className="max-w-[16rem]">
                          <p className="truncate text-fg-muted">{r.test_name}</p>
                          {dup ? <p className="text-xs font-medium text-warning">Possible duplicate</p> : null}
                        </TD>
                        <TD className="whitespace-nowrap">
                          <Badge tone={PROGRESS.complete.tone} dot>
                            {PROGRESS.complete.label}
                          </Badge>
                        </TD>
                        <TD className="whitespace-nowrap">
                          <span className="font-mono text-xs text-fg-muted">{r.report_number}</span>
                          {r.status === "revoked" ? <p className="text-xs font-medium text-danger">Link revoked</p> : null}
                        </TD>
                        <TD className="whitespace-nowrap text-fg-muted">
                          {formatDateOnly(r.report_date)}
                          <p className="text-xs text-fg-subtle">{timeIST(r.created_at)}</p>
                        </TD>
                        <TD className="tabular whitespace-nowrap text-right text-fg-muted">{order?.amount != null ? rupees(order.amount) : "-"}</TD>
                        <TD className={cn("tabular whitespace-nowrap text-right", order?.balance ? "font-semibold text-danger" : "text-fg-subtle")}>
                          {order?.balance != null ? rupees(order.balance) : "-"}
                        </TD>
                      </TR>
                    );
                  })}
                </TBody>
              </Table>
            </div>

            <ul className="divide-y divide-line md:hidden">
              {pageRows.map((row) => {
                if (row.kind === "order") {
                  const o = row.o;
                  const stage = progressOf(o);
                  const bill = openBills[o.id];
                  return (
                    <li key={row.id}>
                      <button type="button" onClick={() => openRow(row)} className="flex w-full flex-col gap-1 px-4 py-3.5 text-left hover:bg-surface-muted">
                        <span className="flex items-center justify-between gap-3">
                          <span className="truncate font-medium text-fg">{displayName(o.patient_name)}</span>
                          <span className="font-mono text-xs font-semibold text-fg">{o.lab_no}</span>
                        </span>
                        <span className="truncate text-sm text-fg-muted">{orderTests(o)}</span>
                        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-fg-subtle">
                          <Badge tone={PROGRESS[stage].tone} dot>
                            {PROGRESS[stage].label}
                          </Badge>
                          <span>
                            {o.lab_results.length ? `${resultsDone(o)} results · ` : ""}
                            {formatDateOnly(o.visit_date)} {timeIST(o.created_at)}
                            {bill ? ` · ${rupees(bill.amount)}` : ""}
                            {bill?.balance ? ` · due ${rupees(bill.balance)}` : ""}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                }
                const r = row.r;
                const labNo = labNoOf(r.file_path);
                const order = labNo ? orderByLabNo[labNo] : undefined;
                return (
                  <li key={row.id}>
                    <button type="button" onClick={() => openRow(row)} className="flex w-full flex-col gap-1 px-4 py-3.5 text-left hover:bg-surface-muted">
                      <span className="flex items-center justify-between gap-3">
                        <span className="truncate font-medium text-fg">{displayName(r.patient_name)}</span>
                        <span className="font-mono text-xs font-semibold text-fg">{labNo ?? "Uploaded"}</span>
                      </span>
                      <span className="truncate text-sm text-fg-muted">{r.test_name}</span>
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-fg-subtle">
                        <Badge tone={PROGRESS.complete.tone} dot>
                          {PROGRESS.complete.label}
                        </Badge>
                        <span>
                          {r.report_number} · {formatDateOnly(r.report_date)} {timeIST(r.created_at)}
                          {order?.amount != null ? ` · ${rupees(order.amount)}` : ""}
                          {order?.balance ? ` · due ${rupees(order.balance)}` : ""}
                          {duplicates.has(r.id) ? " · possible duplicate" : ""}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>

            <div className="flex items-center justify-between gap-4 border-t border-line px-4 py-3 text-sm text-fg-subtle sm:px-5">
              <span>
                {currentPage * PAGE_SIZE + 1}–{Math.min(filtered.length, (currentPage + 1) * PAGE_SIZE)} of {filtered.length}
              </span>
              <div className="flex gap-2">
                <Button variant="secondary" size="sm" icon={<ChevronLeft />} disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>
                  Previous
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  trailingIcon={<ChevronRight />}
                  disabled={currentPage >= pageCount - 1}
                  onClick={() => setPage(currentPage + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          </>
        )}
      </Card>

      <Drawer
        open={Boolean(selected)}
        onClose={closeReport}
        width="lg"
        title={selected ? displayName(selected.patient_name) : ""}
        subtitle={selected ? <span className="font-mono">{selected.report_number}</span> : undefined}
        badge={
          selected ? (
            <Badge tone={statusTone(selected.status)} dot>
              {reportStatusLabel(selected.status)}
            </Badge>
          ) : null
        }
        footer={
          selected ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              {selected.status !== "revoked" ? (
                <Button variant="ghost" size="sm" icon={<XCircle />} loading={busy === "revoke"} onClick={() => void revokeReport()} className="text-danger hover:bg-danger-soft hover:text-danger">
                  Revoke link
                </Button>
              ) : (
                <span />
              )}
              {canEdit ? (
                <Button variant="ghost" size="sm" icon={<Trash2 />} loading={busy === "delete"} onClick={() => void deleteReport()} className="text-danger hover:bg-danger-soft hover:text-danger">
                  Delete permanently
                </Button>
              ) : null}
            </div>
          ) : null
        }
      >
        {selected ? (
          <div className="flex flex-col gap-6">
            {staffNo ? (
              <Alert tone="warning" title="Lab number used as the patient's mobile">
                WhatsApp messages for this report would go to Nova, not the patient. Send it by email or ask the patient for their own number.
              </Alert>
            ) : null}
            {duplicates.has(selected.id) ? (
              <Alert tone="warning">Another report with the same mobile and test was uploaded the same day. Check it isn&apos;t a duplicate.</Alert>
            ) : null}

            <DetailList
              items={[
                { label: "Test", value: selected.test_name },
                { label: "Report date", value: formatDateOnly(selected.report_date) },
                { label: "Mobile", value: <span className="tabular">{selected.patient_mobile}</span> },
                { label: "Email", value: selected.patient_email ?? "Not on file" },
                { label: "Uploaded", value: formatDateTimeIST(selected.created_at) },
                { label: "Opened", value: `${selected.download_count} time${selected.download_count === 1 ? "" : "s"}` },
                selected.revoked_at ? { label: "Revoked", value: formatDateTimeIST(selected.revoked_at) } : null,
              ]}
            />

            <Button variant="secondary" icon={<Download />} loading={busy === "pdf"} onClick={() => void openPdf()}>
              Open PDF
            </Button>

            <section className="rounded-lg border border-line bg-canvas p-4 sm:p-5">
              <div className="flex items-center justify-between gap-3">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-fg">
                  {activeToken ? <Link2 className="size-4 text-accent" aria-hidden="true" /> : <Link2Off className="size-4 text-fg-subtle" aria-hidden="true" />}
                  {newToken ? "New patient link" : "Patient link"}
                </h3>
                {activeToken ? (
                  <a href={reportUrl(activeToken)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline">
                    <ExternalLink className="size-3.5" aria-hidden="true" /> Test link
                  </a>
                ) : null}
              </div>

              {activeToken ? (
                <>
                  <p className="mt-3 break-all rounded-md border border-line bg-surface px-3 py-2 font-mono text-xs text-fg-muted">{reportUrl(activeToken)}</p>
                  <button type="button" onClick={() => setShowMessage((v) => !v)} className="mt-3 text-sm font-medium text-fg-muted underline-offset-4 hover:text-fg hover:underline">
                    {showMessage ? "Hide WhatsApp message" : "Preview WhatsApp message"}
                  </button>
                  {showMessage ? (
                    <pre className="mt-2 whitespace-pre-wrap break-all rounded-md border border-line bg-surface p-3 font-sans text-sm leading-6 text-fg">{buildMessage(selected, activeToken)}</pre>
                  ) : null}
                  <div className="mt-4 flex flex-wrap gap-2">
                    {waConnected && wa ? (
                      <Button
                        size="sm"
                        icon={<Send />}
                        loading={busy === "whatsapp"}
                        onClick={() => {
                          setBusy("whatsapp");
                          void sendReportOnWhatsApp(selected.id)
                            .then((r) => toast({ tone: "success", title: "Sent on WhatsApp", description: r.pdf ? "The PDF and link were sent from Nova's WhatsApp." : "The report link was sent from Nova's WhatsApp." }))
                            .catch((e: unknown) => toast({ tone: "danger", title: "WhatsApp not sent", description: e instanceof Error ? e.message : undefined }))
                            .finally(() => setBusy(null));
                        }}
                      >
                        Send on WhatsApp
                      </Button>
                    ) : null}
                    {wa ? (
                      <Button href={wa} size="sm" variant={waConnected ? "secondary" : "primary"} icon={<MessageCircle />}>
                        Open in WhatsApp
                      </Button>
                    ) : (
                      <Button size="sm" disabled icon={<MessageCircle />}>
                        {staffNo ? "Lab number, not sent" : "No valid mobile"}
                      </Button>
                    )}
                    <Button variant="secondary" size="sm" icon={<Copy />} onClick={() => void copyMessage()}>
                      Copy message
                    </Button>
                    {selected.patient_email ? (
                      <Button variant="secondary" size="sm" icon={<Mail />} loading={busy === "email"} onClick={() => void sendEmail()}>
                        Email link
                      </Button>
                    ) : null}
                  </div>
                  {!selected.patient_email ? <p className="mt-2 text-xs text-fg-subtle">No email on file, so send the link on WhatsApp.</p> : null}
                </>
              ) : (
                <p className="mt-3 text-sm leading-6 text-fg-muted">
                  {selected.status === "revoked"
                    ? "This link was revoked, so the patient can't open the report. Issue a new link to restore access."
                    : "This report was uploaded before links were stored, so the link can't be shown. Issue a new link to share it."}
                </p>
              )}

              <div className="mt-4 border-t border-line pt-4">
                <Button variant="secondary" size="sm" icon={<RefreshCw />} loading={busy === "link"} onClick={() => void regenerateLink()}>
                  {activeToken ? "Issue a new link" : selected.status === "revoked" ? "Restore with new link" : "Create link"}
                </Button>
                {activeToken ? <p className="mt-2 text-xs text-fg-subtle">Issuing a new link stops the current one from working.</p> : null}
              </div>
            </section>

            {selected.status === "revoked" ? (
              <p className="flex items-center gap-2 text-sm text-fg-subtle">
                <AlertTriangle className="size-4 text-warning" aria-hidden="true" /> The patient currently can&apos;t open this report.
              </p>
            ) : null}
          </div>
        ) : null}
      </Drawer>
    </div>
  );
}

export default function AdminReportsPage() {
  return (
    <Suspense fallback={<Skeleton className="h-64 w-full" />}>
      <AdminReportsContent />
    </Suspense>
  );
}
