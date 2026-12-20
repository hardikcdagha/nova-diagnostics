"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowRight, CalendarCheck, FileText, Home, Inbox, RefreshCw, ScrollText, ClipboardList, Upload } from "lucide-react";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  Skeleton,
  Stat,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from "@/components/ds";
import { appointmentAttention } from "@/components/admin/AppointmentPanel";
import { formatDateOnly } from "@/lib/format";
import {
  QUEUES,
  REPORT_LIST_COLUMNS,
  displayName,
  doneFilter,
  isOverdue,
  reportStatusLabel,
  startOfTodayISTIso,
  statusTone,
  todayIST,
  waitingFor,
  type QueueKind,
} from "@/lib/staff";
import { staffSupabase as supabase } from "@/lib/supabase/staffClient";
import type { HomeCollectionRequest, Report } from "@/lib/supabase/types";
import { cn } from "@/lib/utils";
import { LabTodayStrip } from "@/components/lab/LabTodayStrip";

type OpenItem = { kind: QueueKind; id: string; name: string; status: string; created_at: string; note: string | null };

/** Statuses where the lab still owes the patient a reply. */
const NEEDS_REPLY = new Set(["New", "Viewed", "Called", "Contacted"]);

/** Start time of a slot like "7:00 to 8:00 am" or "4 PM" in minutes, for sorting. */
function slotMinutes(slot: string | null) {
  const m = slot?.toLowerCase().match(/(\d{1,2})(?::(\d{2}))?[^ap]*?(am|pm)?/);
  if (!slot || !m) return 24 * 60;
  // The first am/pm in the text applies to the start time ("7:00 to 8:00 am" is morning).
  const meridiem = m[3] ?? slot.toLowerCase().match(/am|pm/)?.[0];
  let h = Number(m[1]) % 12;
  if (meridiem === "pm") h += 12;
  return h * 60 + Number(m[2] ?? 0);
}

const KIND_META: Record<QueueKind, { label: string; icon: typeof Home }> = {
  home: { label: "Home collection", icon: Home },
  prescription: { label: "Prescription", icon: ScrollText },
  enquiry: { label: "Enquiry", icon: ClipboardList },
};

export default function AdminDashboardPage() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<OpenItem[]>([]);
  const [waiting, setWaiting] = useState<OpenItem[]>([]);
  const [visitsToday, setVisitsToday] = useState<HomeCollectionRequest[]>([]);
  const [followUps, setFollowUps] = useState<HomeCollectionRequest[]>([]);
  const [reportsToday, setReportsToday] = useState(0);
  const [recentReports, setRecentReports] = useState<Report[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const [updatedAt, setUpdatedAt] = useState<string>("");

  const load = useCallback(async () => {
    setLoading(true);
    const today = todayIST();
    const [home, rx, enq, todayCount, recent] = await Promise.all([
      supabase.from(QUEUES.home.table).select("*").not("status", "in", doneFilter("home")).order("created_at"),
      supabase.from(QUEUES.prescription.table).select("id, full_name, status, created_at, notes").not("status", "in", doneFilter("prescription")).order("created_at"),
      supabase.from(QUEUES.enquiry.table).select("id, full_name, status, created_at, inquiry_type").not("status", "in", doneFilter("enquiry")).order("created_at"),
      supabase.from("reports").select("id", { count: "exact", head: true }).gte("created_at", startOfTodayISTIso()),
      supabase.from("reports").select(REPORT_LIST_COLUMNS).order("created_at", { ascending: false }).limit(8),
    ]);

    if (home.error || rx.error || enq.error || todayCount.error || recent.error) {
      setError("Some of today's numbers couldn't be loaded. Check your connection and refresh.");
    } else {
      setError(null);
    }

    const homeRows = (home.data ?? []) as HomeCollectionRequest[];
    const items: OpenItem[] = [
      ...homeRows.map((r) => ({ kind: "home" as const, id: r.id, name: r.full_name, status: r.status, created_at: r.created_at, note: r.area_location })),
      ...((rx.data ?? []) as Array<{ id: string; full_name: string; status: string; created_at: string; notes: string | null }>).map((r) => ({
        kind: "prescription" as const,
        id: r.id,
        name: r.full_name,
        status: r.status,
        created_at: r.created_at,
        note: r.notes,
      })),
      ...((enq.data ?? []) as Array<{ id: string; full_name: string; status: string; created_at: string; inquiry_type: string | null }>).map((r) => ({
        kind: "enquiry" as const,
        id: r.id,
        name: r.full_name,
        status: r.status,
        created_at: r.created_at,
        note: r.inquiry_type,
      })),
    ].sort((a, b) => a.created_at.localeCompare(b.created_at));

    setOpen(items);
    setWaiting(items.filter((i) => NEEDS_REPLY.has(i.status)));
    setVisitsToday(
      homeRows
        .filter((r) => r.confirmed_date === today)
        .sort((a, b) => slotMinutes(a.confirmed_time_slot) - slotMinutes(b.confirmed_time_slot)),
    );
    setFollowUps(homeRows.filter((r) => appointmentAttention(r)));
    setReportsToday(todayCount.count ?? 0);
    setRecentReports((recent.data ?? []) as unknown as Report[]);
    setNow(Date.now());
    setUpdatedAt(new Date().toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" }));
    setLoading(false);
  }, []);

  useEffect(() => {
    void Promise.resolve().then(() => load());
    const interval = setInterval(() => void load(), 120_000);
    return () => clearInterval(interval);
  }, [load]);

  const overdue = open.filter((i) => isOverdue(i.created_at, now)).length;

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-fg">Home</h1>
          <p className="mt-1 text-sm text-fg-subtle">
            What needs doing at the lab{updatedAt ? `. Updated ${updatedAt}` : ""}.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" icon={<RefreshCw />} onClick={() => void load()} loading={loading}>
            Refresh
          </Button>
          <Button href="/admin/reports/upload" size="sm" icon={<Upload />}>
            Upload report
          </Button>
        </div>
      </div>

      {error ? <Alert tone="danger">{error}</Alert> : null}

      <div className="desk-metrics grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <Stat
          label="Open requests"
          value={loading || error ? "–" : open.length}
          hint={overdue ? `${overdue} waiting over 24 hours` : "None waiting over a day"}
          icon={<Inbox />}
          tone={overdue ? "warning" : "neutral"}
        />
        <Stat label="Home visits today" value={loading || error ? "–" : visitsToday.length} hint="Confirmed for today" icon={<CalendarCheck />} />
        <Stat label="Reports uploaded today" value={loading || error ? "–" : reportsToday} hint="Since midnight, India time" icon={<FileText />} />
        <Stat
          label="Bookings to fix"
          value={loading || error ? "–" : followUps.length}
          hint="Missing details or past date"
          icon={<AlertTriangle />}
          tone={followUps.length ? "danger" : "neutral"}
        />
      </div>

      <LabTodayStrip />

      <div className="grid gap-6 xl:grid-cols-[1.4fr_1fr]">
        <Card padded={false} className="overflow-hidden">
          <CardHeader title="Waiting for a reply" description="New and in-progress requests, oldest first. Over a day is highlighted." />
          {loading ? (
            <div className="flex flex-col gap-3 p-5">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : error && waiting.length === 0 ? (
            <EmptyState className="desk-empty" icon={<AlertTriangle />} title="Couldn't load requests" description="Refresh to try again." />
          ) : waiting.length === 0 ? (
            <EmptyState className="desk-empty" icon={<Inbox />} title="All caught up" description="New requests will appear here." />
          ) : (
            <ul className="divide-y divide-line">
              {waiting.slice(0, 10).map((item) => {
                const meta = KIND_META[item.kind];
                const Icon = meta.icon;
                const late = isOverdue(item.created_at, now);
                return (
                  <li key={`${item.kind}-${item.id}`}>
                    <Link
                      href={`${QUEUES[item.kind].path}/?id=${item.id}`}
                      className="flex items-center gap-4 px-5 py-3.5 transition-colors hover:bg-surface-muted"
                    >
                      <span className="grid size-9 shrink-0 place-items-center rounded-md bg-surface-muted text-fg-subtle">
                        <Icon className="size-4" aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium text-fg">{displayName(item.name)}</span>
                        <span className="block truncate text-sm text-fg-subtle">
                          {meta.label}
                          {item.note ? ` · ${item.note}` : ""}
                        </span>
                      </span>
                      <span className="hidden shrink-0 sm:block">
                        <Badge tone={statusTone(item.status)} dot>
                          {item.status}
                        </Badge>
                      </span>
                      <span className={cn("w-20 shrink-0 text-right text-sm tabular", late ? "font-semibold text-warning" : "text-fg-subtle")}>
                        {waitingFor(item.created_at, now)}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
          {waiting.length > 10 ? (
            <p className="border-t border-line px-5 py-3 text-sm text-fg-subtle">
              {waiting.length - 10} more waiting. See each queue in the menu.
            </p>
          ) : null}
        </Card>

        <div className="flex flex-col gap-6">
          <Card padded={false} className="overflow-hidden">
            <CardHeader
              title="Home visits today"
              actions={
                <Link href={QUEUES.home.path} className="text-sm font-medium text-accent hover:underline">
                  All visits
                </Link>
              }
            />
            {loading ? (
              <div className="p-5">
                <Skeleton className="h-12 w-full" />
              </div>
            ) : visitsToday.length === 0 ? (
              <p className="px-5 py-6 text-sm text-fg-subtle">No confirmed home visits for today.</p>
            ) : (
              <ul className="divide-y divide-line">
                {visitsToday.map((r) => (
                  <li key={r.id}>
                    <Link href={`${QUEUES.home.path}/?id=${r.id}`} className="flex items-center justify-between gap-4 px-5 py-3 hover:bg-surface-muted">
                      <span className="min-w-0">
                        <span className="block truncate font-medium text-fg">{displayName(r.full_name)}</span>
                        <span className="block truncate text-sm text-fg-subtle">{r.confirmed_address ?? r.area_location}</span>
                      </span>
                      <span className="shrink-0 text-sm font-medium text-fg">{r.confirmed_time_slot}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {followUps.length ? (
            <Card padded={false} className="overflow-hidden border-warning-line">
              <CardHeader title="Bookings to fix" description="These home visits need details or closing." />
              <ul className="divide-y divide-line">
                {followUps.slice(0, 6).map((r) => (
                  <li key={r.id}>
                    <Link href={`${QUEUES.home.path}/?id=${r.id}`} className="block px-5 py-3 hover:bg-surface-muted">
                      <span className="block truncate font-medium text-fg">{displayName(r.full_name)}</span>
                      <span className="block text-sm text-warning">{appointmentAttention(r)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
        </div>
      </div>

      <Card padded={false} className="overflow-hidden">
        <CardHeader
          title="Latest reports"
          actions={
            <Link href="/admin/reports" className="inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline">
              All reports <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          }
        />
        {loading ? (
          <div className="flex flex-col gap-3 p-5">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : recentReports.length === 0 ? (
          <EmptyState className="desk-empty" icon={<FileText />} title="No reports yet" action={<Button href="/admin/reports/upload">Upload the first report</Button>} />
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>Patient</TH>
                <TH className="hidden md:table-cell">Report no.</TH>
                <TH>Test</TH>
                <TH>Report date</TH>
                <TH>Status</TH>
                <TH className="text-right">Opened</TH>
              </tr>
            </THead>
            <TBody>
              {recentReports.map((r) => (
                <TR key={r.id}>
                  <TD className="font-medium">
                    <Link href={`/admin/reports/?id=${r.id}`} className="hover:text-accent hover:underline">
                      {displayName(r.patient_name)}
                    </Link>
                  </TD>
                  <TD className="hidden font-mono text-xs text-fg-subtle md:table-cell">{r.report_number}</TD>
                  <TD className="max-w-[16rem] truncate text-fg-muted">{r.test_name}</TD>
                  <TD className="whitespace-nowrap text-fg-muted">{formatDateOnly(r.report_date)}</TD>
                  <TD>
                    <Badge tone={statusTone(r.status)} dot>
                      {reportStatusLabel(r.status)}
                    </Badge>
                  </TD>
                  <TD className="tabular text-right text-fg-muted">{r.download_count}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
    </div>
  );
}
