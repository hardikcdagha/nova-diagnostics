"use client";

/**
 * Spec screen 15: critical calls. Every critical result from the last 14 days,
 * waiting first, with who was told once a call is logged. Calls are logged on
 * the visit (permanent record with read-back).
 */

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { PhoneCall, ShieldCheck } from "lucide-react";
import { Alert, Badge, Card, EmptyState, Segmented, Skeleton, Table, TBody, TD, TH, THead, TR } from "@/components/ds";
import { explain } from "@/lib/lab/api";
import { formatNumber } from "@/lib/lab/logic";
import { staffSupabase as db } from "@/lib/supabase/staffClient";

type Res = {
  id: string;
  value_num: number | null;
  value_text: string | null;
  unit: string | null;
  ref_text: string | null;
  flag: string;
  entered_at: string | null;
  lab_parameters: { name: string; decimals: number } | null;
  lab_visits: { id: string; lab_no: string; patient_name: string; mobile: string | null; doctor_name: string | null; status: string } | null;
};
type Call = { result_id: string; informed_name: string; method: string; read_back: boolean; called_at: string };

const ago = (iso: string | null) => {
  if (!iso) return "";
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  return m < 60 ? `${m} min` : m < 2880 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} days`;
};

export default function CriticalPage() {
  const [view, setView] = useState<"waiting" | "done">("waiting");
  const [rows, setRows] = useState<Res[] | null>(null);
  const [calls, setCalls] = useState<Call[]>([]);
  const [callsMissing, setCallsMissing] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const since = new Date(Date.now() - 14 * 86_400_000).toISOString();
    const res = await db
      .from("lab_results")
      .select("id, value_num, value_text, unit, ref_text, flag, entered_at, lab_parameters(name, decimals), lab_visits!inner(id, lab_no, patient_name, mobile, doctor_name, status)")
      .in("flag", ["LL", "HH"])
      .gte("entered_at", since)
      .neq("lab_visits.status", "cancelled")
      .order("entered_at", { ascending: true })
      .limit(200);
    if (res.error) {
      setError(explain(res.error, "Couldn't load critical results."));
      setRows([]);
      return;
    }
    setError("");
    const list = (res.data ?? []) as unknown as Res[];
    setRows(list);
    if (list.length) {
      const c = await db.from("lab_critical_calls").select("result_id, informed_name, method, read_back, called_at").in("result_id", list.map((r) => r.id));
      setCallsMissing(Boolean(c.error));
      setCalls(c.error ? [] : ((c.data ?? []) as Call[]));
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  const callFor = (id: string) => calls.filter((c) => c.result_id === id);
  const shown = (rows ?? []).filter((r) => (view === "waiting" ? callFor(r.id).length === 0 : callFor(r.id).length > 0));
  const waiting = (rows ?? []).filter((r) => callFor(r.id).length === 0).length;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-fg">Critical calls</h1>
          <p className="mt-1 text-sm text-fg-subtle">Critical results from the last 14 days. Each needs a logged call to the doctor or patient, whatever the payment or report status.</p>
        </div>
        <Segmented
          label="View"
          value={view}
          onChange={setView}
          options={[
            { value: "waiting", label: "Waiting", count: waiting },
            { value: "done", label: "Informed" },
          ]}
        />
      </div>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {callsMissing ? <Alert tone="warning">The call log isn&apos;t set up in the database yet, so every critical result shows as waiting. Ask Codex to apply the QC and critical-call migration.</Alert> : null}
      <Card padded={false} className="overflow-hidden">
        {!rows ? (
          <div className="p-6">
            <Skeleton className="h-40 w-full" />
          </div>
        ) : shown.length === 0 ? (
          <EmptyState icon={view === "waiting" ? <ShieldCheck /> : <PhoneCall />} title={view === "waiting" ? "No critical result is waiting" : "No calls logged yet"} description={view === "waiting" ? "Results beyond the critical limits appear here as soon as they are entered." : "Logged calls appear here with who was told and how."} />
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>Result</TH>
                <TH>Patient</TH>
                <TH>Contact</TH>
                <TH>{view === "waiting" ? "Waiting" : "Informed"}</TH>
                <TH className="text-right">Action</TH>
              </tr>
            </THead>
            <TBody>
              {shown.map((r) => {
                const v = r.lab_visits;
                const done = callFor(r.id);
                const value = r.value_num != null ? formatNumber(Number(r.value_num), r.lab_parameters?.decimals ?? 1) : r.value_text;
                return (
                  <TR key={r.id}>
                    <TD>
                      <span className="block font-medium">{r.lab_parameters?.name}</span>
                      <span className="flex items-center gap-2 text-sm">
                        <b className="tabular text-danger">
                          {value} {r.unit}
                        </b>
                        <Badge tone="danger">{r.flag === "LL" ? "Critical low" : "Critical high"}</Badge>
                      </span>
                      {r.ref_text ? <span className="block text-xs text-fg-subtle">Normal {r.ref_text}</span> : null}
                    </TD>
                    <TD>
                      <span className="block font-medium">{v?.patient_name}</span>
                      <span className="block font-mono text-xs text-fg-subtle">{v?.lab_no}</span>
                    </TD>
                    <TD className="text-sm">
                      {v?.doctor_name || "Walk-in / No referrer"}
                      {v?.mobile ? <span className="block text-xs text-fg-subtle">Patient {v.mobile}</span> : null}
                    </TD>
                    <TD className="text-sm text-fg-muted">
                      {view === "waiting" ? (
                        <b className="text-danger">{ago(r.entered_at)}</b>
                      ) : (
                        done.map((c) => (
                          <span key={c.called_at} className="block">
                            {c.informed_name} by {c.method.replace("_", " ")}
                            {c.read_back ? ", read back" : ""} ·{" "}
                            {new Date(c.called_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}
                          </span>
                        ))
                      )}
                    </TD>
                    <TD className="text-right">
                      {v ? (
                        <Link
                          href={`/admin/lab/visit/?id=${v.id}`}
                          className={`inline-flex min-h-9 items-center gap-1.5 rounded-md px-3 text-sm font-semibold ${view === "waiting" ? "bg-primary text-fg-inverse hover:bg-primary-hover" : "border border-line-strong text-fg hover:bg-surface-muted"}`}
                        >
                          <PhoneCall className="size-4" aria-hidden="true" />
                          {view === "waiting" ? "Call and log" : "Open"}
                        </Link>
                      ) : null}
                    </TD>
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
