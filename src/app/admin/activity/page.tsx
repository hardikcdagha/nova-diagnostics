"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Activity, ClipboardList, FileText, Home, RefreshCw, ScrollText, Search } from "lucide-react";
import { Alert, Badge, Button, Card, EmptyState, Segmented, Skeleton } from "@/components/ds";
import { displayName, reportStatusLabel, statusTone } from "@/lib/staff";
import { staffSupabase as supabase } from "@/lib/supabase/staffClient";

type ActivityKind = "report" | "home_collection" | "prescription" | "enquiry";
type FilterKind = "all" | ActivityKind;

type ActivityEntry = {
  id: string;
  kind: ActivityKind;
  title: string;
  person: string;
  detail: string;
  status: string;
  created_at: string;
  href: string;
};

const KIND_META: Record<ActivityKind, { label: string; icon: typeof Activity; href: string }> = {
  report: { label: "Report", icon: FileText, href: "/admin/reports" },
  home_collection: { label: "Home collection", icon: Home, href: "/admin/home-collections" },
  prescription: { label: "Prescription", icon: ScrollText, href: "/admin/prescription-requests" },
  enquiry: { label: "Enquiry", icon: ClipboardList, href: "/admin/enquiries" },
};

const FILTERS: Array<{ key: FilterKind; label: string }> = [
  { key: "all", label: "All" },
  { key: "report", label: "Reports" },
  { key: "home_collection", label: "Home collections" },
  { key: "prescription", label: "Prescriptions" },
  { key: "enquiry", label: "Enquiries" },
];

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
}

export default function AdminActivityPage() {
  const [entries, setEntries] = useState<ActivityEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<FilterKind>("all");
  const [query, setQuery] = useState("");

  const loadEntries = useCallback(async () => {
    setRefreshing(true);
    setError("");
    try {
      const [reportsRes, homeRes, prescriptionRes, enquiriesRes] = await Promise.all([
        supabase.from("reports").select("id, report_number, patient_name, test_name, status, created_at").order("created_at", { ascending: false }).limit(40),
        supabase.from("home_collection_requests").select("id, full_name, status, area_location, test_package_required, created_at").order("created_at", { ascending: false }).limit(40),
        supabase.from("prescription_requests").select("id, full_name, status, preferred_service, created_at").order("created_at", { ascending: false }).limit(40),
        supabase.from("contact_enquiries").select("id, full_name, status, inquiry_type, created_at").order("created_at", { ascending: false }).limit(40),
      ]);

      const failed = [reportsRes, homeRes, prescriptionRes, enquiriesRes].find((response) => response.error);
      if (failed?.error) throw failed.error;

      const merged: ActivityEntry[] = [
        ...(reportsRes.data ?? []).map((record) => ({
          id: `report-${record.id}`,
          kind: "report" as const,
          title: "Report uploaded",
          person: record.patient_name,
          detail: `${record.test_name} · ${record.report_number}`,
          status: record.status,
          created_at: record.created_at,
          href: `/admin/reports/?id=${record.id}`,
        })),
        ...(homeRes.data ?? []).map((record) => ({
          id: `home-${record.id}`,
          kind: "home_collection" as const,
          title: "Home visit requested",
          person: record.full_name,
          detail: record.area_location || record.test_package_required || "Home collection request",
          status: record.status,
          created_at: record.created_at,
          href: `${KIND_META.home_collection.href}/?id=${record.id}`,
        })),
        ...(prescriptionRes.data ?? []).map((record) => ({
          id: `prescription-${record.id}`,
          kind: "prescription" as const,
          title: "Prescription uploaded",
          person: record.full_name,
          detail: record.preferred_service ? `Preferred contact: ${record.preferred_service}` : "Prescription upload request",
          status: record.status,
          created_at: record.created_at,
          href: `${KIND_META.prescription.href}/?id=${record.id}`,
        })),
        ...(enquiriesRes.data ?? []).map((record) => ({
          id: `enquiry-${record.id}`,
          kind: "enquiry" as const,
          title: "Enquiry received",
          person: record.full_name,
          detail: record.inquiry_type || "General enquiry",
          status: record.status,
          created_at: record.created_at,
          href: `${KIND_META.enquiry.href}/?id=${record.id}`,
        })),
      ];

      merged.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
      setEntries(merged);
    } catch (caught) {
      console.error("[AdminActivity] Could not load records:", caught);
      setError("Activity records could not be loaded. Try again in a moment.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(() => loadEntries());
  }, [loadEntries]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries.filter((e) => (filter === "all" || e.kind === filter) && (!q || `${e.person} ${e.detail}`.toLowerCase().includes(q)));
  }, [entries, filter, query]);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-fg">Activity</h1>
          <p className="mt-1 text-sm text-fg-subtle">The latest 40 records of each kind, newest first. Times are India time.</p>
        </div>
        <Button variant="secondary" size="sm" icon={<RefreshCw />} loading={refreshing} onClick={() => void loadEntries()}>
          Refresh
        </Button>
      </div>

      {error ? <Alert tone="danger">{error}</Alert> : null}

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <Segmented<FilterKind> label="Filter activity" value={filter} onChange={setFilter} options={FILTERS.map((f) => ({ value: f.key, label: f.label }))} />
        <div className="relative lg:w-80">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Filter by patient or details"
            placeholder="Patient or details"
            className="h-10 w-full rounded-md border border-line-input bg-surface pl-9 pr-3 text-sm text-fg shadow-xs outline-none placeholder:text-fg-subtle focus:border-focus focus:shadow-focus"
          />
        </div>
      </div>

      <Card padded={false} className="overflow-hidden">
        {loading ? (
          <div className="flex flex-col gap-3 p-6">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : visible.length === 0 ? (
          <EmptyState icon={<Activity />} title={query ? "No matches" : "No activity yet"} />
        ) : (
          <ul className="divide-y divide-line">
            {visible.map((e) => {
              const meta = KIND_META[e.kind];
              const Icon = meta.icon;
              return (
                <li key={e.id}>
                  <Link href={e.href} className="flex items-center gap-4 px-5 py-3.5 transition-colors hover:bg-surface-muted">
                    <span className="grid size-9 shrink-0 place-items-center rounded-md bg-surface-muted text-fg-subtle">
                      <Icon className="size-4" aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm">
                        <span className="font-medium text-fg">{displayName(e.person)}</span>
                        <span className="text-fg-subtle"> · {e.title}</span>
                      </span>
                      <span className="block truncate text-sm text-fg-muted">{e.detail}</span>
                    </span>
                    <span className="hidden shrink-0 sm:block">
                      <Badge tone={statusTone(e.status)} dot>
                        {e.kind === "report" ? reportStatusLabel(e.status) : e.status}
                      </Badge>
                    </span>
                    <span className="hidden w-40 shrink-0 text-right text-sm text-fg-subtle md:block">{formatDateTime(e.created_at)}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
