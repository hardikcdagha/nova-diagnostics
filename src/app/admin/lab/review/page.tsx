"use client";

/**
 * Spec screen 14: review and sign-off. Reports whose results are all entered
 * wait here for the pathologist, who can approve and release in one step or
 * return the report to staff with a reason.
 */

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { BadgeCheck, CornerUpLeft, Eye, Inbox } from "lucide-react";
import { Alert, Badge, Button, Card, EmptyState, Skeleton, Table, TBody, TD, TH, THead, TR, useFeedback } from "@/components/ds";
import { explain, isPathologist, loadVisit, publishReport, setResultStatus, updateVisit } from "@/lib/lab/api";
import { differentialMessage, differentialTotal, formatAge } from "@/lib/lab/logic";
import { buildReportPdf } from "@/lib/lab/reportPdf";
import { staffSupabase as db } from "@/lib/supabase/staffClient";

type Row = {
  id: string;
  lab_no: string;
  patient_name: string;
  age_years: number | null;
  age_months: number | null;
  age_days: number | null;
  sex: string;
  mobile: string | null;
  doctor_name: string | null;
  clinical_notes: string | null;
  status: string;
  created_at: string;
  lab_visit_tests: Array<{ test_name: string; status: string }>;
  lab_results: Array<{ id: string; visit_test_id: string; status: string; flag: string | null; entered_at: string | null; value_num: number | null; value_text: string | null; lab_parameters: { code: string } | null }>;
};

/** The first differential count in the visit that doesn't add up to 100%, if any. */
const differentialIssue = (r: Row) => {
  const tests = [...new Set(r.lab_results.map((x) => x.visit_test_id))];
  for (const t of tests) {
    const d = differentialTotal(r.lab_results.filter((x) => x.visit_test_id === t).map((x) => ({ code: x.lab_parameters?.code ?? "", value: x.value_num == null ? null : Number(x.value_num) })));
    if (d && !d.ok) return d;
  }
  return null;
};

const waited = (iso: string | null) => {
  if (!iso) return "";
  const mins = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (mins < 60) return `${mins} min`;
  const h = Math.round(mins / 60);
  return h < 48 ? `${h} h` : `${Math.round(h / 24)} days`;
};

export default function ReviewPage() {
  const { toast, confirm } = useFeedback();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState("");
  const [doctor, setDoctor] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await db
      .from("lab_visits")
      .select("id, lab_no, patient_name, age_years, age_months, age_days, sex, mobile, doctor_name, clinical_notes, status, created_at, lab_visit_tests(test_name, status), lab_results(id, visit_test_id, status, flag, entered_at, value_num, value_text, lab_parameters(code))")
      .in("status", ["registered", "collected", "in_progress", "ready"])
      .order("created_at")
      .limit(300);
    if (res.error) {
      setError(explain(res.error, "Couldn't load the review queue."));
      setRows([]);
      return;
    }
    setError("");
    const all = (res.data ?? []) as unknown as Row[];
    // Waiting for review: something entered, nothing still pending, not all verified.
    setRows(
      all.filter((r) => {
        const filled = r.lab_results.filter((x) => x.value_num != null || (x.value_text ?? "") !== "");
        return filled.length > 0 && !r.lab_results.some((x) => x.status === "pending" && (x.value_num != null || (x.value_text ?? "") !== "")) && filled.some((x) => x.status === "entered");
      }),
    );
  }, []);

  useEffect(() => {
    void Promise.resolve().then(load);
    void isPathologist().then(setDoctor);
  }, [load]);

  const approve = async (r: Row) => {
    const diff = differentialIssue(r);
    if (diff) {
      toast({ tone: "danger", title: `Differential count is ${differentialMessage(diff)}`, description: "Open the report and correct it, or return it to staff." });
      return;
    }
    const crit = r.lab_results.filter((x) => x.flag === "LL" || x.flag === "HH").length;
    const ok = await confirm({
      title: `Approve and release ${r.lab_no}?`,
      description: `${crit ? `${crit} critical value${crit === 1 ? "" : "s"}: make sure the doctor has been informed. ` : ""}The results are signed in your name, the PDF is created on the letterhead${r.mobile ? " and published to the patient" : ". Add a mobile number on the visit to publish it"}.`,
      confirmLabel: "Approve and release",
    });
    if (!ok) return;
    setBusy(r.id);
    try {
      await setResultStatus(r.lab_results.filter((x) => x.status === "entered").map((x) => x.id), "verified");
      await updateVisit(r.id, { status: "ready" });
      if (r.mobile) {
        const b = await loadVisit(r.id);
        const pdf = await buildReportPdf({ visit: b.visit, tests: b.tests, results: b.results, parameters: b.parameters, panels: b.panels, verifiedAt: new Date().toISOString() });
        const label = b.tests.filter((t) => t.status !== "cancelled").map((t) => t.test_name).join(", ");
        const res = await publishReport(b, pdf, label.length > 120 ? `${label.slice(0, 117)}...` : label);
        toast({ tone: "success", title: `Released · ${r.lab_no}`, description: `Report ${res.reportNumber} is in the patient's account.` });
      } else {
        toast({ tone: "success", title: `Approved · ${r.lab_no}`, description: "Add the patient's mobile on the visit, then publish." });
      }
      await load();
    } catch (e) {
      toast({ tone: "danger", title: "Couldn't release", description: e instanceof Error ? e.message : undefined });
      await load();
    } finally {
      setBusy(null);
    }
  };

  const giveBack = async (r: Row) => {
    const reason = window.prompt(`Why is ${r.lab_no} going back? Staff will see this note.`)?.trim();
    if (!reason) return;
    setBusy(r.id);
    try {
      const stamp = new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });
      await updateVisit(r.id, { clinical_notes: [r.clinical_notes, `Returned for correction ${stamp}: ${reason}`].filter(Boolean).join("\n"), status: "in_progress" });
      // Values stay on screen; marking them pending sends the report back to Results pending.
      const ids = r.lab_results.filter((x) => x.status === "entered").map((x) => x.id);
      if (ids.length) {
        const res = await db.from("lab_results").update({ status: "pending" }).in("id", ids);
        if (res.error) throw new Error(explain(res.error, "Couldn't return the report."));
      }
      toast({ tone: "info", title: `Returned · ${r.lab_no}`, description: "It's back with staff under Results pending." });
      await load();
    } catch (e) {
      toast({ tone: "danger", title: "Couldn't return it", description: e instanceof Error ? e.message : undefined });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-fg">Review and sign-off</h1>
        <p className="mt-1 text-sm text-fg-subtle">
          {doctor ? "Reports waiting for your approval, oldest first." : "Reports staff have sent for review. A pathologist approves and releases them."}
        </p>
      </div>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Card padded={false} className="overflow-hidden">
        {!rows ? (
          <div className="p-6">
            <Skeleton className="h-40 w-full" />
          </div>
        ) : rows.length === 0 ? (
          <EmptyState icon={<Inbox />} title="Nothing waiting for review" description="Reports appear here when staff send them for review from result entry." />
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>Lab no.</TH>
                <TH>Patient</TH>
                <TH>Tests</TH>
                <TH>Flags</TH>
                <TH>Waiting</TH>
                <TH className="text-right">Actions</TH>
              </tr>
            </THead>
            <TBody>
              {rows.map((r) => {
                const abnormal = r.lab_results.filter((x) => x.flag && x.flag !== "LL" && x.flag !== "HH").length;
                const critical = r.lab_results.filter((x) => x.flag === "LL" || x.flag === "HH").length;
                const last = r.lab_results.map((x) => x.entered_at).filter(Boolean).sort().pop() ?? null;
                return (
                  <TR key={r.id}>
                    <TD className="font-mono font-semibold">{r.lab_no}</TD>
                    <TD>
                      <span className="block font-medium">{r.patient_name}</span>
                      <span className="block text-xs text-fg-subtle">
                        {[formatAge(r.age_years, r.age_months, r.age_days), r.sex].filter(Boolean).join(" · ")}
                        {r.doctor_name ? ` · ${r.doctor_name}` : ""}
                      </span>
                    </TD>
                    <TD className="max-w-xs text-sm text-fg-muted">{r.lab_visit_tests.filter((t) => t.status !== "cancelled").map((t) => t.test_name).join(", ")}</TD>
                    <TD>
                      <span className="flex flex-wrap gap-1">
                        {critical ? <Badge tone="danger">{critical} critical</Badge> : null}
                        {abnormal ? <Badge tone="warning">{abnormal} abnormal</Badge> : null}
                        {!critical && !abnormal ? <Badge tone="success">All normal</Badge> : null}
                        {differentialIssue(r) ? <Badge tone="danger">Differential {differentialMessage(differentialIssue(r)!)}</Badge> : null}
                      </span>
                    </TD>
                    <TD className="text-sm text-fg-muted">{waited(last)}</TD>
                    <TD className="text-right">
                      <div className="flex justify-end gap-2">
                        <Link href={`/admin/lab/visit/?id=${r.id}`} className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-line-strong px-3 text-sm font-medium text-fg hover:bg-surface-muted">
                          <Eye className="size-4" aria-hidden="true" /> Open
                        </Link>
                        {doctor ? (
                          <>
                            <Button size="sm" variant="ghost" icon={<CornerUpLeft />} disabled={busy === r.id} onClick={() => void giveBack(r)}>
                              Return
                            </Button>
                            <Button size="sm" icon={<BadgeCheck />} loading={busy === r.id} onClick={() => void approve(r)}>
                              Approve and release
                            </Button>
                          </>
                        ) : null}
                      </div>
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
