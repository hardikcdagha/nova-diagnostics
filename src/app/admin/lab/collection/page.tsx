"use client";

/**
 * Spec screen 09: collection and receiving. Scan-first list of samples to
 * collect, with Record collection, labels and rejection (recollection) notes.
 */

import { shiftDay } from "@/lib/format";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CheckCircle2, RotateCcw, ScanLine, TestTube2 } from "lucide-react";
import { Alert, Badge, Button, Card, EmptyState, Segmented, Skeleton, Table, TBody, TD, TH, THead, TR, useFeedback } from "@/components/ds";
import { SampleLabelsButton } from "@/components/lab/SampleLabels";
import { explain } from "@/lib/lab/api";
import { matchesLabNo } from "@/lib/lab/labNo";
import { formatAge } from "@/lib/lab/logic";
import { staffSupabase as db } from "@/lib/supabase/staffClient";
import { todayIST } from "@/lib/staff";

const SAMPLE_LIMIT = 200;

type Row = {
  id: string;
  lab_no: string;
  visit_date: string;
  created_at: string;
  patient_name: string;
  age_years: number | null;
  age_months: number | null;
  age_days: number | null;
  sex: string;
  mobile: string | null;
  sample_source: "lab" | "home" | "outside";
  priority: "routine" | "urgent";
  collected_at: string | null;
  clinical_notes: string | null;
  status: string;
  lab_visit_tests: Array<{ test_id: string; test_name: string; status: string; lab_tests: { container: string | null; sample_type: string | null } | null }>;
};
type View = "waiting" | "collected";

const time = (iso: string) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export default function CollectionPage() {
  const { toast, confirm } = useFeedback();
  const [view, setView] = useState<View>("waiting");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState("");
  const [scan, setScan] = useState("");
  const [highlight, setHighlight] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const request = useRef(0);
  const load = useCallback(async () => {
    const id = ++request.current;
    const today = todayIST();
    const since = shiftDay(today, -6);
    setRows(null);
    setError("");
    let q = db
      .from("lab_visits")
      .select("id, lab_no, visit_date, created_at, patient_name, age_years, age_months, age_days, sex, mobile, sample_source, priority, collected_at, clinical_notes, status, lab_visit_tests(test_id, test_name, status, lab_tests(container, sample_type))")
      .neq("status", "cancelled")
      .order("priority", { ascending: false })
      .order("created_at")
      .limit(SAMPLE_LIMIT);
    q = view === "waiting" ? q.is("collected_at", null).gte("visit_date", since).lte("visit_date", today)
      : q.not("collected_at", "is", null).gte("collected_at", today + "T00:00:00+05:30")
        .lt("collected_at", shiftDay(today, 1) + "T00:00:00+05:30");
    const res = await q;
    if (id !== request.current) return;
    if (res.error) {
      setError(explain(res.error, "Couldn't load samples."));
      setRows([]);
      return;
    }
    setError("");
    setRows((res.data ?? []) as unknown as Row[]);
  }, [view]);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  const collect = async (r: Row) => {
    setBusy(r.id);
    const res = await db.from("lab_visits").update({ collected_at: new Date().toISOString(), status: r.status === "registered" ? "collected" : r.status }).eq("id", r.id);
    setBusy(null);
    if (res.error) return toast({ tone: "danger", title: "Couldn't record collection", description: explain(res.error, "Please try again.") });
    toast({ tone: "success", title: `Collected · ${r.lab_no}` });
    await load();
  };

  const reject = async (r: Row) => {
    const ok = await confirm({
      title: `Reject the sample for ${r.lab_no}?`,
      description: "The visit goes back to waiting so the sample can be collected again. The reason is added to the visit's notes.",
      confirmLabel: "Reject and recollect",
      tone: "danger",
    });
    if (!ok) return;
    const reason = window.prompt("Reason (for example: haemolysed, clotted, wrong tube, not enough sample)")?.trim();
    if (!reason) return;
    const stamp = new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });
    const notes = [r.clinical_notes, `Sample rejected ${stamp}: ${reason}. Recollection needed.`].filter(Boolean).join("\n");
    const res = await db.from("lab_visits").update({ collected_at: null, status: "registered", clinical_notes: notes }).eq("id", r.id);
    if (res.error) return toast({ tone: "danger", title: "Couldn't reject", description: explain(res.error, "Please try again.") });
    toast({ tone: "warning", title: `Recollection needed · ${r.lab_no}` });
    await load();
  };

  const onScan = () => {
    const code = scan.trim();
    if (!code || !rows) return;
    const hit = rows.find((r) => r.lab_no === code) ?? rows.find((r) => matchesLabNo(r.lab_no, code));
    if (!hit) {
      toast({ tone: "warning", title: `${code} isn't in this list`, description: view === "waiting" ? "It may already be collected. Check the Collected tab." : "Check the Waiting tab." });
      return;
    }
    setHighlight(hit.id);
    document.getElementById(`row-${hit.id}`)?.scrollIntoView({ block: "center", behavior: "smooth" });
    setScan("");
  };

  const tubes = (r: Row) => [...new Set(r.lab_visit_tests.filter((t) => t.status !== "cancelled").map((t) => t.lab_tests?.container || "Sample"))];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-fg">Collection and receiving</h1>
          <p className="mt-1 text-sm text-fg-subtle">{view === "waiting" ? "Last 7 days, urgent first." : "Collected today (IST)."} Scan a label to find a sample.</p>
        </div>
        <Segmented<View>
          label="View"
          value={view}
          onChange={(v) => {
            setView(v);
            setHighlight(null);
          }}
          options={[
            { value: "waiting", label: "Waiting" },
            { value: "collected", label: "Collected today" },
          ]}
        />
      </div>

      <div className="relative max-w-md">
        <ScanLine className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" aria-hidden="true" />
        <input
          autoFocus
          value={scan}
          onChange={(e) => setScan(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              onScan();
            }
          }}
          aria-label="Scan or type a lab number"
          placeholder="Scan a label or type the lab number"
          className="h-11 w-full rounded-md border border-line-input bg-surface pl-10 pr-3 font-mono text-sm text-fg outline-none placeholder:font-sans placeholder:text-fg-subtle focus:border-focus focus:shadow-focus"
        />
      </div>

      {error ? <Alert tone="danger">{error}</Alert> : null}

      {rows?.length === SAMPLE_LIMIT && <p role="status" className="text-sm text-fg-subtle">Showing the first {SAMPLE_LIMIT} samples. More may be available.</p>}
      <Card padded={false} className="overflow-hidden">
        {error ? null : !rows ? (
          <div className="p-6">
            <Skeleton className="h-40 w-full" />
          </div>
        ) : rows.length === 0 ? (
          <EmptyState icon={<TestTube2 />} title={view === "waiting" ? "Nothing waiting" : "Nothing collected yet today"} description={view === "waiting" ? "No samples awaiting collection in the last 7 days." : "Samples appear here once collection is recorded."} />
        ) : (
          <Table className="sample-table">
            <THead>
              <tr>
                <TH>Lab no.</TH>
                <TH>Patient</TH>
                <TH>Containers</TH>
                <TH>{view === "waiting" ? "Registered" : "Collected"}</TH>
                <TH className="text-right">Actions</TH>
              </tr>
            </THead>
            <TBody>
              {rows.map((r) => (
                <TR key={r.id} id={`row-${r.id}`} selected={highlight === r.id}>
                  <TD className="whitespace-nowrap">
                    <Link href={`/admin/lab/visit/?id=${r.id}`} className="font-mono font-semibold text-fg hover:text-accent">
                      {r.lab_no}
                    </Link>
                    <span className="mt-0.5 flex gap-1">
                      {r.priority === "urgent" ? <Badge tone="danger">Urgent</Badge> : null}
                      {r.sample_source !== "lab" ? <Badge tone="info">{r.sample_source === "home" ? "Home" : "Outside"}</Badge> : null}
                    </span>
                  </TD>
                  <TD>
                    <span className="block font-medium">{r.patient_name}</span>
                    <span className="block text-xs text-fg-subtle">
                      {[formatAge(r.age_years, r.age_months, r.age_days), r.sex].filter(Boolean).join(" · ")}
                      {r.clinical_notes?.includes("Recollection needed") ? <b className="ml-1 text-danger">· recollection</b> : null}
                    </span>
                  </TD>
                  <TD className="text-sm">
                    {tubes(r).join(", ")}
                    <span className="block text-xs text-fg-subtle">{r.lab_visit_tests.filter((t) => t.status !== "cancelled").map((t) => t.test_name).join(", ")}</span>
                  </TD>
                  <TD className="whitespace-nowrap text-sm text-fg-muted">{time(view === "waiting" ? r.created_at : (r.collected_at ?? r.created_at))}</TD>
                  <TD className="text-right">
                    <div className="flex flex-wrap justify-end gap-2">
                      <SampleLabelsButton visit={r} tests={r.lab_visit_tests} />
                      {view === "waiting" ? (
                        <Button size="sm" icon={<CheckCircle2 />} loading={busy === r.id} onClick={() => void collect(r)}>
                          Record collection
                        </Button>
                      ) : (
                        <Button size="sm" variant="ghost" icon={<RotateCcw />} onClick={() => void reject(r)}>
                          Reject
                        </Button>
                      )}
                    </div>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
    </div>
  );
}
