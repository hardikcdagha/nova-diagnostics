"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { FlaskConical, RefreshCw, Search, UserPlus } from "lucide-react";
import { Alert, Badge, Button, Card, EmptyState, Input, Segmented, Skeleton, Table, TBody, TD, TH, THead, TR } from "@/components/ds";
import { loadWorklist, type WorklistRow } from "@/lib/lab/api";
import { formatAge, rupees } from "@/lib/lab/logic";
import { todayIST } from "@/lib/staff";
import { staffSupabase } from "@/lib/supabase/staffClient";

type Stage = "pending" | "verify" | "publish" | "published" | "cancelled";
type Filter = "all" | Stage;

const STAGE: Record<Stage, { label: string; tone: "neutral" | "warning" | "accent" | "success" | "danger" | "info" }> = {
  pending: { label: "Results pending", tone: "warning" },
  verify: { label: "To verify", tone: "info" },
  publish: { label: "Ready to publish", tone: "accent" },
  published: { label: "Published", tone: "success" },
  cancelled: { label: "Cancelled", tone: "danger" },
};

function stageOf(row: Pick<WorklistRow, "status" | "lab_results">): Stage {
  if (row.status === "cancelled") return "cancelled";
  if (row.status === "published") return "published";
  const rs = row.lab_results;
  if (rs.length === 0 || rs.some((r) => r.status === "pending")) return "pending";
  if (rs.some((r) => r.status !== "verified")) return "verify";
  return "publish";
}

function timeIST(iso: string) {
  return new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
}

export default function LabWorklistPage() {
  const router = useRouter();
  const [date, setDate] = useState(todayIST());
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [rows, setRows] = useState<WorklistRow[]>([]);
  const [balances, setBalances] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await loadWorklist({ from: date, to: date, search: query });
      setRows(res.rows);
      setBalances(res.balances);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load the worklist.");
    } finally {
      setLoading(false);
    }
  }, [date, query]);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  // Search as you type, after a short pause.
  useEffect(() => {
    const t = window.setTimeout(() => setQuery(search.trim()), 300);
    return () => window.clearTimeout(t);
  }, [search]);

  const withStage = useMemo(() => rows.map((r) => ({ row: r, stage: stageOf(r) })), [rows]);
  const counts = useMemo(() => {
    const c: Record<Filter, number> = { all: withStage.length, pending: 0, verify: 0, publish: 0, published: 0, cancelled: 0 };
    withStage.forEach(({ stage }) => (c[stage] += 1));
    return c;
  }, [withStage]);
  const shown = withStage.filter(({ stage }) => filter === "all" || stage === filter);

  const balanceOf = (r: WorklistRow) => {
    const inv = Array.isArray(r.lab_invoices) ? r.lab_invoices[0] : r.lab_invoices;
    return inv ? (balances[inv.id] ?? 0) : 0;
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-fg">Lab worklist</h1>
          <p className="mt-1 text-sm text-fg-subtle">Every registration, from sample to published report.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" icon={<RefreshCw />} onClick={() => void load()} loading={loading}>
            Refresh
          </Button>
          <Button href="/admin/lab/register" size="sm" icon={<UserPlus />}>
            New registration
          </Button>
        </div>
      </div>

      {error ? <Alert tone="danger">{error}</Alert> : null}

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="relative lg:w-80">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              // A barcode scanner types the lab number and presses Enter: open that visit.
              if (e.key !== "Enter") return;
              const code = search.trim();
              if (!/^\d{6}-\d{3,}$/.test(code)) return;
              e.preventDefault();
              void (async () => {
                const { data } = await staffSupabase.from("lab_visits").select("id").eq("lab_no", code).maybeSingle();
                const hit = data as { id: string } | null;
                if (hit) router.push(`/admin/lab/visit/?id=${hit.id}`);
                else setError(`No visit with lab number ${code}.`);
              })();
            }}
            autoFocus
            aria-label="Search all dates, or scan a label"
            placeholder="Scan a label, or type lab no., name or mobile"
            className="h-10 w-full rounded-md border border-line-input bg-surface pl-9 pr-3 text-sm text-fg shadow-xs outline-none placeholder:text-fg-subtle focus:border-focus focus:shadow-focus"
          />
        </div>
        <div className="w-44">
          <Input type="date" aria-label="Date" value={date} max={todayIST()} disabled={Boolean(query)} onChange={(e) => setDate(e.target.value || todayIST())} />
        </div>
        <div className="overflow-x-auto lg:ml-auto">
          <Segmented<Filter>
            label="Stage"
            value={filter}
            onChange={setFilter}
            options={[
              { value: "all", label: "All", count: counts.all },
              { value: "pending", label: "Pending", count: counts.pending },
              { value: "verify", label: "To verify", count: counts.verify },
              { value: "publish", label: "To publish", count: counts.publish },
              { value: "published", label: "Published", count: counts.published },
            ]}
          />
        </div>
      </div>

      <Card padded={false} className="overflow-hidden">
        {loading && rows.length === 0 ? (
          <div className="flex flex-col gap-3 p-6">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : shown.length === 0 ? (
          <EmptyState
            icon={<FlaskConical />}
            title={query ? "No matches" : filter !== "all" ? "Nothing at this stage" : "No registrations on this day"}
            description={query ? "Try the lab number, part of the name, or the mobile number." : "Register a patient to start."}
            action={
              <Button href="/admin/lab/register" icon={<UserPlus />}>
                New registration
              </Button>
            }
          />
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>Lab no.</TH>
                <TH>Patient</TH>
                <TH>Tests</TH>
                <TH>Stage</TH>
                <TH className="text-right">Balance</TH>
                <TH className="text-right">Time</TH>
              </tr>
            </THead>
            <TBody>
              {shown.map(({ row, stage }) => {
                const done = row.lab_results.filter((r) => r.status !== "pending").length;
                const bal = balanceOf(row);
                return (
                  <TR key={row.id} interactive onClick={() => router.push(`/admin/lab/visit/?id=${row.id}`)}>
                    <TD className="whitespace-nowrap font-mono text-sm">
                      <a href={`/admin/lab/visit/?id=${row.id}`} onClick={(e) => e.preventDefault()} className="font-semibold text-fg hover:text-accent">
                        {row.lab_no}
                      </a>
                      {row.priority === "urgent" ? (
                        <Badge tone="danger" className="ml-2">
                          Urgent
                        </Badge>
                      ) : null}
                    </TD>
                    <TD>
                      <span className="block font-medium">{row.patient_name}</span>
                      <span className="block text-xs text-fg-subtle">
                        {formatAge(row.age_years, row.age_months, row.age_days)} · {row.sex}
                        {row.doctor_name ? ` · ${row.doctor_name}` : ""}
                      </span>
                    </TD>
                    <TD className="max-w-xs">
                      <span className="line-clamp-2 text-sm">{row.lab_visit_tests.filter((t) => t.status !== "cancelled").map((t) => t.test_name).join(", ")}</span>
                    </TD>
                    <TD>
                      <Badge tone={STAGE[stage].tone} dot>
                        {STAGE[stage].label}
                      </Badge>
                      {stage === "pending" && row.lab_results.length ? (
                        <span className="ml-2 text-xs text-fg-subtle">
                          {done}/{row.lab_results.length}
                        </span>
                      ) : null}
                    </TD>
                    <TD className={`text-right tabular ${bal > 0 ? "font-semibold text-danger" : "text-fg-subtle"}`}>{bal > 0 ? rupees(bal) : "Paid"}</TD>
                    <TD className="whitespace-nowrap text-right text-sm text-fg-subtle">{query ? `${row.visit_date} ` : ""}{timeIST(row.created_at)}</TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
      </Card>
    </div>
  );
}
