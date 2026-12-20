"use client";

import { Fragment, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, Ban, PhoneCall, FileCheck2, FileText, History, ListPlus, Pencil, Printer, RotateCcw, Save, Send, TestTube2, Trash2, Wallet } from "lucide-react";
import { Alert, Badge, Button, Card, Drawer, Field, Input, Segmented, Select, Skeleton, Table, TBody, TD, TH, THead, TR, Textarea, useFeedback } from "@/components/ds";
import {
  addPayment,
  bigChange,
  deleteVisit,
  loadCriticalCalls,
  loadPrevious,
  logCriticalCall,
  loadVisit,
  publishReport,
  saveResults,
  setResultStatus,
  updateInvoice,
  updateVisit,
  type CriticalCall,
  type PreviousResult,
  type VisitBundle,
} from "@/lib/lab/api";
import { ageInDays, DIFFERENTIAL_CODES, differentialMessage, differentialTotal, evaluateFormula, flagFor, flagLabel, formatAge, formatNumber, formulaContext, hidesReference, parseNumeric, pickRange, rangeText, rupees, type Flag } from "@/lib/lab/logic";
import { buildReportPdf } from "@/lib/lab/reportPdf";
import { buildBillPdf } from "@/lib/lab/billPdf";
import { titleYears, withTitle } from "@/lib/lab/titles";
import { PAYMENT_MODES, VISIT_STATUS, type LabParameter, type LabResult, type PaymentMode } from "@/lib/lab/types";
import { staffSupabase } from "@/lib/supabase/staffClient";
import { LabNoEditor } from "@/components/lab/LabNoEditor";
import { ChangeTestsDrawer } from "@/components/lab/ChangeTests";
import { SampleLabelsButton } from "@/components/lab/SampleLabels";
import { useStaff } from "@/components/admin/AdminLayoutShell";
import { isValidIndianMobile, normalizeIndianMobile } from "@/lib/utils";
import { openPage } from "@/lib/lab/openPage";

type Row = {
  r: LabResult;
  p: LabParameter;
  raw: string;
  /** What the box shows: the same as raw, or a starting value that doesn't count yet. */
  shown: string;
  num: number | null;
  flag: Flag;
  refText: string;
  refLow: number | null;
  refHigh: number | null;
  dirty: boolean;
  /** Filled by its auto-fill formula (staff can type over it). */
  auto: boolean;
  /** Urine, stool and semen examinations show no reference values. */
  noReference: boolean;
  prev: PreviousResult | null;
  delta: number | null;
};

/**
 * Results that start filled in, by parameter code; staff type over them when they differ.
 * The value only counts (is saved and printed) once another result of the same examination is in, so a
 * urine nobody has looked at yet can't go out with a result.
 */
const STARTS_AS: Record<string, string> = { U_RBC: "Absent" };

function initialRaw(r: LabResult, p: LabParameter | undefined) {
  if (r.value_text != null && r.value_text !== "") return r.value_text;
  // Formula values are shown to their printed decimals (BUN 14.0), so compare them the same way.
  if (r.value_num != null && p?.formula && (p.result_type === "calculated" || p.result_type === "numeric")) return formatNumber(Number(r.value_num), p.decimals).replace(/,/g, "");
  if (r.value_num != null) return p && p.result_type === "numeric" ? String(Number(r.value_num)) : String(r.value_num);
  return "";
}

type Pair = { r: LabResult; p: LabParameter };

/**
 * Works out every calculated and auto-filled value. Typed values feed the
 * formulas; calculated values can feed other formulas (for example LDL into
 * the LDL/HDL ratio), so it runs a few passes. Values are rounded to the
 * printed decimals before they feed anything else, as on the report.
 *
 * One order can hold the same line twice, e.g. WBC and Eosinophils in both a
 * CBC and an AEC. A formula uses the values typed in its own test first, then
 * a value typed anywhere else on the order. An empty box never hides a value
 * typed in another test.
 */
function deriveValues(base: Pair[], text: Record<string, string>, autoFill: (id: string) => boolean, ctx: Record<string, number>) {
  const shared: Record<string, number | null> = { ...ctx };
  const own: Record<string, Record<string, number | null>> = {};
  const put = (testId: string, code: string, n: number | null) => {
    (own[testId] ??= {})[code] = n;
    if (n != null || !(code in shared)) shared[code] = n;
  };
  const formulaRows = base.filter(({ r, p }) => p.formula && (p.result_type === "calculated" || (p.result_type === "numeric" && autoFill(r.id))));
  const ids = new Set(formulaRows.map((x) => x.r.id));
  for (const { r, p } of base) {
    if (!ids.has(r.id) && p.result_type !== "calculated") put(r.visit_test_id, p.code, parseNumeric(text[r.id] ?? ""));
  }
  const out: Record<string, number | null> = {};
  for (let pass = 0; pass < 4; pass++) {
    for (const { r, p } of formulaRows) {
      const values = { ...shared };
      for (const [code, v] of Object.entries(own[r.visit_test_id] ?? {})) if (v != null) values[code] = v;
      let n: number | null = null;
      try {
        n = evaluateFormula(p.formula!, values);
      } catch {
        n = null;
      }
      if (n != null) n = Number(n.toFixed(p.decimals));
      out[r.id] = n;
      put(r.visit_test_id, p.code, n);
    }
  }
  return out;
}

/** Auto-fill results whose saved value differs from the formula: someone typed the analyser's value, so keep it. */
function typedOver(b: VisitBundle) {
  const base = b.results.map((r) => ({ r, p: b.parameters[r.parameter_id] })).filter((x): x is Pair => Boolean(x.p));
  const text = Object.fromEntries(base.map(({ r, p }) => [r.id, initialRaw(r, p)]));
  const ctx = formulaContext(ageInDays(b.visit.age_years, b.visit.age_months, b.visit.age_days), b.visit.sex);
  const calc = deriveValues(base, text, () => true, ctx);
  const out = new Set<string>();
  for (const { r, p } of base) {
    if (p.result_type !== "numeric" || !p.formula || !text[r.id].trim()) continue;
    const saved = parseNumeric(text[r.id]);
    const c = calc[r.id];
    if (c == null || saved == null || Math.abs(saved - c) > 0.5 * 10 ** -p.decimals) out.add(r.id);
  }
  return out;
}

function VisitInner() {
  const id = useSearchParams().get("id") ?? "";
  const { toast, confirm } = useFeedback();
  const [bundle, setBundle] = useState<VisitBundle | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<"results" | "bill">("results");
  const [raw, setRaw] = useState<Record<string, string>>({});
  // Auto-fill results staff have typed over; the rest follow their formula.
  const [manual, setManual] = useState<Set<string>>(new Set());
  // Comments can no longer be typed here; one saved earlier is kept as it is.
  const [comments, setComments] = useState<Record<string, string>>({});
  // Every staff role publishes directly (no review step); only admins may delete an order.
  const { canEdit } = useStaff();
  const [busy, setBusy] = useState<"" | "save" | "verify" | "publish" | "reopen">("");
  const [centreName, setCentreName] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [testsOpen, setTestsOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [previous, setPrevious] = useState<Record<string, PreviousResult>>({});
  const [calls, setCalls] = useState<CriticalCall[]>([]);
  // Spec rule 3: show the saved state on screen.
  const [saveState, setSaveState] = useState<{ kind: "idle" | "saving" | "saved" | "failed"; at?: string; msg?: string }>({ kind: "idle" });
  const [callFor, setCallFor] = useState<Row | null>(null);
  const inputs = useRef<Record<string, HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null>>({});
  const saveBar = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    if (!id) {
      setError("No visit chosen. Open one from the worklist.");
      return;
    }
    try {
      const b = await loadVisit(id);
      setBundle(b);
      setRaw((was) => {
        const next: Record<string, string> = {};
        for (const r of b.results) {
          const p = b.parameters[r.parameter_id];
          const text = initialRaw(r, p);
          // Left out, it shows its starting value. One staff have emptied stays empty.
          if (!text && p && STARTS_AS[p.code] && was[r.id] !== "") continue;
          next[r.id] = text;
        }
        return next;
      });
      setManual(typedOver(b));
      setComments(Object.fromEntries(b.results.map((r) => [r.id, r.comment ?? ""])));
      setError("");
      void loadPrevious(b.visit, [...new Set(b.results.map((r) => r.parameter_id))]).then(setPrevious);
      void loadCriticalCalls(b.visit.id).then(setCalls);
      if (b.visit.centre_id) {
        const { data } = await staffSupabase.from("lab_centres").select("name").eq("id", b.visit.centre_id).maybeSingle();
        setCentreName((data as { name: string } | null)?.name ?? null);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load this visit.");
    }
  }, [id]);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  const v = bundle?.visit;
  const ageDays = v ? ageInDays(v.age_years, v.age_months, v.age_days) : 0;

  /* ---------- Derived rows (ranges, flags, calculations) ---------- */

  const rows: Row[] = useMemo(() => {
    if (!bundle || !v) return [];
    const base = bundle.results.map((r) => ({ r, p: bundle.parameters[r.parameter_id] })).filter((x): x is Pair => Boolean(x.p));
    const autoFill = (rid: string) => !manual.has(rid);
    const calc = deriveValues(base, raw, autoFill, formulaContext(ageDays, v.sex));
    // Orders already released or cancelled stay as they were.
    const open = v.status !== "published" && v.status !== "cancelled";
    const started = (x: LabResult) => base.some(({ r }) => r.visit_test_id === x.visit_test_id && r.panel_id === x.panel_id && (raw[r.id] ?? "").trim());
    return base.map(({ r, p }) => {
      const start = open && raw[r.id] === undefined ? (STARTS_AS[p.code] ?? "") : "";
      let text = raw[r.id] ?? (start && started(r) ? start : "");
      let num: number | null = null;
      let auto = false;
      if (p.result_type === "calculated") {
        num = calc[r.id] ?? null;
        text = num == null ? "" : formatNumber(num, p.decimals).replace(/,/g, "");
      } else if (p.result_type === "numeric" && p.formula && autoFill(r.id) && calc[r.id] != null) {
        num = calc[r.id]!;
        text = formatNumber(num, p.decimals).replace(/,/g, "");
        auto = true;
      } else if (p.result_type === "numeric") {
        num = parseNumeric(text);
      }
      const range = pickRange(p.lab_reference_ranges ?? [], v.sex, ageDays);
      const flag = text.trim() ? flagFor(num, text, range) : null;
      const original = initialRaw(r, p);
      return {
        r,
        p,
        raw: text,
        shown: text || start,
        num,
        flag,
        refText: rangeText(range, p.decimals),
        refLow: range?.low ?? null,
        refHigh: range?.high ?? null,
        dirty: text !== original || (comments[r.id] ?? "") !== (r.comment ?? ""),
        auto,
        noReference: hidesReference(r.panel_id ? bundle.panels[r.panel_id]?.name : null, p.code),
        prev: previous[p.id] ?? null,
        delta: bigChange(num, previous[p.id]?.value_num ?? null),
      };
    });
  }, [bundle, v, raw, manual, comments, ageDays, previous]);

  // Any staff member can change a result, including released ones, and publish again (the history keeps every change).
  const dirtyCount = rows.filter((x) => x.dirty).length;

  // Differential counts must add up to 100% before review or release.
  const differentials = useMemo(() => {
    const byTest = new Map<string, Row[]>();
    for (const x of rows) byTest.set(x.r.visit_test_id, [...(byTest.get(x.r.visit_test_id) ?? []), x]);
    const out = new Map<string, NonNullable<ReturnType<typeof differentialTotal>>>();
    for (const [tid, list] of byTest) {
      const d = differentialTotal(list.map((x) => ({ code: x.p.code, value: x.raw.trim() ? x.num : null })));
      if (d) out.set(tid, d);
    }
    return out;
  }, [rows]);
  const diffProblem = [...differentials.values()].find((d) => !d.ok) ?? null;
  const blockForDifferential = () => {
    if (!diffProblem) return false;
    toast({ tone: "danger", title: `Differential count is ${differentialMessage(diffProblem)}`, description: "Neutrophils, lymphocytes, monocytes, eosinophils and basophils must add up to 100% before the report goes for review or release." });
    return true;
  };

  // Don't lose typed values to a stray tab close or refresh.
  useEffect(() => {
    if (!dirtyCount) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirtyCount]);
  const filled = rows.filter((x) => x.raw.trim());
  const pendingCount = rows.filter((x) => !x.raw.trim()).length;
  const toVerify = filled.filter((x) => x.r.status !== "verified");

  /* ---------- Actions ---------- */

  const persist = async () => {
    const changed = rows.filter((x) => (x.dirty || (x.p.result_type === "calculated" && x.raw !== initialRaw(x.r, x.p))));
    if (!changed.length) return 0;
    await saveResults(
      changed.map((x) => {
        const isNum = x.p.result_type === "numeric" || x.p.result_type === "calculated";
        return {
          id: x.r.id,
          value_text: isNum ? (x.raw.trim() && x.num == null ? x.raw.trim() : null) : x.raw.trim() || null,
          value_num: isNum ? x.num : null,
          unit: x.p.unit,
          ref_low: x.refLow,
          ref_high: x.refHigh,
          ref_text: x.refText || null,
          flag: x.flag,
          comment: (comments[x.r.id] ?? "").trim() || null,
          status: x.raw.trim() ? "entered" : "pending",
        };
      }),
    );
    if (v && v.status !== "published" && v.status !== "cancelled") await updateVisit(v.id, { status: "in_progress" });
    return changed.length;
  };

  const stamp = () => new Date().toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

  const save = async () => {
    setBusy("save");
    setSaveState({ kind: "saving" });
    try {
      const n = await persist();
      await load();
      setSaveState({ kind: "saved", at: stamp() });
      if (!n) toast({ tone: "info", title: "Nothing new to save" });
    } catch (e) {
      // Values stay on screen; nothing typed is lost.
      setSaveState({ kind: "failed", msg: e instanceof Error ? e.message : "Couldn't save." });
    } finally {
      setBusy("");
    }
  };

  const pdfFor = async (b: VisitBundle, draft: boolean) =>
    buildReportPdf({
      visit: b.visit,
      tests: b.tests,
      results: b.results,
      parameters: b.parameters,
      panels: b.panels,
      centreName,
      verifiedAt: b.results.map((r) => r.verified_at).filter(Boolean).sort().pop() ?? null,
      draft,
    });

  // One step: save what's typed, sign the results and release the report.
  const publish = async () => {
    if (!bundle) return;
    if (blockForDifferential()) return;
    if (!filled.length) {
      toast({ tone: "warning", title: "Enter at least one result first" });
      return;
    }
    // Also when a released order went back to the worklist because its tests changed.
    const again = bundle.visit.status === "published" || Boolean(bundle.visit.report_id);
    const critical = filled.filter((x) => x.flag === "LL" || x.flag === "HH");
    const jumps = filled.filter((x) => x.delta != null && x.dirty);
    const notes = [
      critical.length ? `${critical.length} critical value${critical.length === 1 ? "" : "s"}: ${critical.map((x) => x.p.name).join(", ")}. Make sure the doctor is informed.` : "",
      jumps.length ? `Big change since the last report: ${jumps.map((x) => `${x.p.name} (${x.delta! > 0 ? "+" : ""}${x.delta}%)`).join(", ")}. Check the sample and entry.` : "",
      pendingCount ? `${pendingCount} blank result${pendingCount === 1 ? " is" : "s are"} left off the report.` : "",
    ].filter(Boolean);
    const ok = await confirm({
      title: again ? "Publish the corrected report?" : "Publish this report?",
      description: [
        ...notes,
        again
          ? "A new report and link are created with the changes. Revoke the old link under Reports and Orders if it should stop working."
          : bundle.visit.mobile
            ? `The results are signed in your name. The report gets a secure link for ${normalizeIndianMobile(bundle.visit.mobile)}.`
            : "The results are signed in your name. There's no mobile on this order, so print or download the report, or email it, on the next page.",
      ].join(" "),
      confirmLabel: again ? "Publish corrected" : "Publish",
    });
    if (!ok) return;
    setBusy("publish");
    try {
      await persist();
      const fresh = await loadVisit(id);
      const ids = fresh.results.filter((r) => r.status === "entered").map((r) => r.id);
      if (ids.length) await setResultStatus(ids, "verified");
      const b = await loadVisit(id);
      const bytes = await pdfFor(b, false);
      const label = b.tests.filter((t) => t.status !== "cancelled").map((t) => t.test_name).join(", ");
      const res = await publishReport(b, bytes, label.length > 120 ? `${label.slice(0, 117)}...` : label);
      toast({ tone: "success", title: again ? "Corrected report published" : "Report published", description: res.reportNumber });
      // Next: send it, download it or print it.
      openPage(`/admin/lab/send/?id=${id}&new=1`);
      return;
    } catch (e) {
      const msg = e instanceof Error ? e.message : "";
      toast({
        tone: "danger",
        title: "Couldn't publish",
        description: /Only a pathologist/i.test(msg) ? "Staff publishing needs a small database update (migration 20261201180000). Until then, ask an admin to publish." : msg || undefined,
      });
      await load();
    } finally {
      setBusy("");
    }
  };

  const cancelVisit = async () => {
    if (!bundle) return;
    const ok = await confirm({
      title: `Cancel ${bundle.visit.lab_no}?`,
      description:
        bundle.visit.status === "published"
          ? "It drops out of the worklist, insights and reagent counts. The published report link still works: revoke it under Reports and Orders if needed. Payments stay in the ledger; refund them on the Bill tab."
          : "It drops out of the worklist, insights and reagent counts. Payments stay in the ledger; refund them on the Bill tab.",
      confirmLabel: "Cancel visit",
      cancelLabel: "Keep it",
      tone: "danger",
    });
    if (!ok) return;
    try {
      await updateVisit(bundle.visit.id, { status: "cancelled" });
      await load();
      toast({ tone: "success", title: "Visit cancelled" });
    } catch (e) {
      toast({ tone: "danger", title: "Couldn't cancel", description: e instanceof Error ? e.message : undefined });
    }
  };

  const removeVisit = async () => {
    if (!bundle) return;
    const vv = bundle.visit;
    const paid = bundle.payments.reduce((n, p) => n + Number(p.amount_inr), 0);
    const ok = await confirm({
      title: `Delete ${vv.lab_no} permanently?`,
      description: [
        `The order for ${vv.patient_name} is removed for good: its tests and results, the bill${paid ? ` and payments (${rupees(paid)})` : ""}${vv.report_id ? ", and the released report, whose patient link stops working" : ""}.`,
        "This can't be undone. To keep a record instead, use Cancel visit.",
      ].join(" "),
      confirmLabel: "Delete permanently",
      cancelLabel: "Keep it",
      tone: "danger",
    });
    if (!ok) return;
    try {
      await deleteVisit(vv.id);
      toast({ tone: "success", title: `${vv.lab_no} deleted` });
      openPage("/admin/reports/");
    } catch (e) {
      toast({ tone: "danger", title: "Couldn't delete", description: e instanceof Error ? e.message : undefined });
    }
  };

  const markCollected = async () => {
    await updateVisit(id, { collected_at: new Date().toISOString(), status: "collected" });
    await load();
  };

  /* ---------- Render ---------- */

  if (error) {
    return (
      <div className="flex flex-col gap-4">
        <Button href="/admin/reports/" variant="ghost" size="sm" icon={<ArrowLeft />} className="self-start">
          Reports and Orders
        </Button>
        <Alert tone="danger">{error}</Alert>
        {id ? (
          <Button variant="secondary" size="sm" icon={<RotateCcw />} className="self-start" onClick={() => void load()}>
            Try again
          </Button>
        ) : null}
      </div>
    );
  }
  if (!bundle || !v) {
    return (
      <div className="flex flex-col gap-4" aria-busy="true">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-96 w-full" />
      </div>
    );
  }

  const status = VISIT_STATUS[v.status];
  // Group rows: visit test -> panel.
  const groups = bundle.tests
    .filter((t) => t.status !== "cancelled")
    .map((t) => {
      const mine = rows.filter((x) => x.r.visit_test_id === t.id).sort((a, b) => a.r.position - b.r.position);
      const sections: Array<{ title: string; rows: Row[] }> = [];
      for (const x of mine) {
        const title = x.r.panel_id ? (bundle.panels[x.r.panel_id]?.name ?? "") : "";
        const last = sections[sections.length - 1];
        if (last && last.title === title) last.rows.push(x);
        else sections.push({ title, rows: [x] });
      }
      return { test: t, sections };
    });
  // Enter skips calculated and auto-filled values; click one to type the analyser's value over it.
  // Screen order (test by test, as printed), not the order results were stored in.
  const order = groups
    .flatMap((g) => g.sections.flatMap((sec) => sec.rows))
    .filter((x) => x.p.result_type !== "calculated" && !x.auto && x.r.status !== "verified")
    .map((x) => x.r.id);
  const focusNext = (rid: string, back = false) => {
    const i = order.indexOf(rid);
    const next = order[back ? i - 1 : i + 1];
    const box = next ? inputs.current[next] : null;
    box?.focus();
    // As with Tab: what's already in the box (such as Absent) is selected, so typing replaces it.
    if (box instanceof HTMLInputElement) box.select();
  };

  // Tab or Enter to the next box: the browser only scrolls it just into the window, where the top bar or the
  // Save bar at the bottom can still cover it. Bring it to the middle of the part of the page you can see.
  const keepInView = (e: React.FocusEvent<HTMLDivElement>) => {
    const el = e.target as HTMLElement;
    if (!e.currentTarget.contains(el) || saveBar.current?.contains(el)) return;
    requestAnimationFrame(() => {
      if (document.activeElement !== el) return;
      const r = el.getBoundingClientRect();
      const top = (document.querySelector(".staff-shell header")?.getBoundingClientRect().bottom ?? 0) + 12;
      const bottom = (saveBar.current?.getBoundingClientRect().top ?? window.innerHeight) - 12;
      if (r.top >= top && r.bottom <= bottom) return;
      const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      window.scrollBy({ top: (r.top + r.bottom) / 2 - (top + bottom) / 2, behavior: calm ? "auto" : "smooth" });
    });
  };

  return (
    <div className="flex flex-col gap-6 pb-32" onFocusCapture={keepInView}>
      <div className="flex flex-col gap-3">
        <Button href="/admin/reports/" variant="ghost" size="sm" icon={<ArrowLeft />} className="self-start">
          Reports and Orders
        </Button>
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <LabNoEditor
                visitId={v.id}
                labNo={v.lab_no}
                // A released report carries its number, and so does a cancelled order's record.
                locked={!canEdit || v.status === "published" || v.status === "cancelled" || Boolean(v.report_id)}
                // Only the number is replaced, so results typed but not saved yet stay on the page.
                onChanged={(labNo) => setBundle((b) => (b && b.visit.id === v.id ? { ...b, visit: { ...b.visit, lab_no: labNo } } : b))}
              />
              <Badge tone={status.tone} dot>
                {status.label}
              </Badge>
              {v.priority === "urgent" ? <Badge tone="danger">Urgent</Badge> : null}
              {v.status === "published" && v.published_at ? (
                <span className="text-sm text-fg-subtle">
                  on {new Date(v.published_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}
                </span>
              ) : null}
            </div>
            <p className="mt-1 text-lg font-medium text-fg">{v.patient_name}</p>
            <p className="text-sm text-fg-subtle">
              {[formatAge(v.age_years, v.age_months, v.age_days), v.sex].filter(Boolean).join(" · ")} · {v.mobile ? normalizeIndianMobile(v.mobile) : "no mobile"} · Ref: {v.doctor_name || "Walk-in / No referrer"}
              {centreName ? ` · ${centreName}` : ""}
            </p>
            {v.clinical_notes ? <p className="mt-1 text-sm text-fg-muted">Notes: {v.clinical_notes}</p> : null}
          </div>
          <div className="flex flex-wrap gap-2">
            {v.status === "published" ? (
              <Button size="sm" href={`/admin/lab/send/?id=${v.id}`} icon={<Send />}>
                Send report
              </Button>
            ) : null}
            {!v.collected_at ? (
              <Button variant="secondary" size="sm" icon={<TestTube2 />} onClick={() => void markCollected()}>
                Mark sample collected
              </Button>
            ) : null}
            <SampleLabelsButton visit={v} tests={bundle.tests} />
            {v.status !== "cancelled" ? (
              <Button variant="secondary" size="sm" icon={<ListPlus />} onClick={() => setTestsOpen(true)}>
                Change tests
              </Button>
            ) : null}
            <Button variant="secondary" size="sm" icon={<Pencil />} onClick={() => setEditOpen(true)}>
              Edit details
            </Button>
            <Button variant="secondary" size="sm" icon={<History />} onClick={() => setHistoryOpen(true)}>
              History
            </Button>
            {v.status !== "cancelled" ? (
              <Button variant="ghost" size="sm" icon={<Ban />} onClick={() => void cancelVisit()}>
                Cancel visit
              </Button>
            ) : null}
            {canEdit ? (
              <Button variant="ghost" size="sm" icon={<Trash2 />} className="text-danger hover:text-danger" onClick={() => void removeVisit()}>
                Delete order
              </Button>
            ) : null}
          </div>
        </div>
      </div>

      <Segmented
        label="Section"
        value={tab}
        onChange={setTab}
        options={[
          { value: "results", label: "Results" },
          { value: "bill", label: bundle.balance > 0 ? `Bill (due ${rupees(bundle.balance)})` : "Bill" },
        ]}
      />

      {tab === "results" ? (
        <>
          {(() => {
            const crit = rows.filter((x) => (x.flag === "LL" || x.flag === "HH") && x.raw.trim());
            if (!crit.length) return null;
            const unlogged = crit.filter((x) => !calls.some((c) => c.result_id === x.r.id));
            return (
              <Alert tone={unlogged.length ? "danger" : "success"} title={unlogged.length ? `Critical value${crit.length === 1 ? "" : "s"}: inform the doctor` : "Critical values: doctor informed"}>
                <ul className="mt-1 flex flex-col gap-2">
                  {crit.map((x) => {
                    const done = calls.filter((c) => c.result_id === x.r.id);
                    return (
                      <li key={x.r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                        <span>
                          <b>{x.p.name}</b> {x.raw} {x.p.unit} ({flagLabel(x.flag)})
                        </span>
                        {done.length ? (
                          <span className="text-fg-muted">
                            Told {done.map((c) => `${c.informed_name} by ${c.method.replace("_", " ")}${c.read_back ? ", read back" : ""} at ${new Date(c.called_at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })}`).join("; ")}
                          </span>
                        ) : null}
                        <Button size="sm" variant={done.length ? "ghost" : "secondary"} icon={<PhoneCall />} onClick={() => setCallFor(x)}>
                          {done.length ? "Log another call" : "Log the call"}
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              </Alert>
            );
          })()}
          <Card padded={false} className="overflow-hidden">
            <ul className="flex flex-wrap divide-x divide-line text-sm">
              <li className="flex items-center gap-2 px-4 py-2.5">
                <TestTube2 className="size-4 text-fg-subtle" aria-hidden="true" />
                {v.collected_at ? `Collected ${new Date(v.collected_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}` : <b className="text-warning">Sample not collected yet</b>}
              </li>
              {groups.map(({ test, sections }) => {
                const all = sections.flatMap((x) => x.rows).filter((x) => x.p.result_type !== "calculated");
                const done = all.filter((x) => x.raw.trim()).length;
                return (
                  <li key={test.id} className="px-4 py-2.5">
                    <span className={done === all.length ? "text-success" : "text-fg"}>{test.test_name}</span>{" "}
                    <span className="tabular text-fg-subtle">
                      {done}/{all.length}
                    </span>
                  </li>
                );
              })}
            </ul>
          </Card>
          {groups.map(({ test, sections }) => {
            const showReference = sections.some((s) => s.rows.some((x) => !x.noReference));
            return (
            <Card key={test.id} padded={false} className="overflow-hidden">
              <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3">
                <h2 className="font-semibold text-fg">{test.test_name}</h2>
                <span className="text-xs text-fg-subtle">
                  {sections.flatMap((s) => s.rows).filter((x) => x.r.status === "verified").length}/{sections.flatMap((s) => s.rows).length} verified
                </span>
              </div>
              <Table>
                <THead>
                  <tr>
                    <TH className="w-[32%]">Parameter</TH>
                    <TH className="w-[24%]">Result</TH>
                    <TH>Unit</TH>
                    {showReference ? <TH>Reference</TH> : null}
                    <TH>Previous</TH>
                    <TH>Flag</TH>
                  </tr>
                </THead>
                <TBody>
                  {sections.map((s, si) => (
                    <SectionRows
                      canEditVerified
                      showReference={showReference}
                      key={`${test.id}-${si}`}
                      title={sections.length > 1 || s.title !== test.test_name ? s.title : ""}
                      rows={s.rows}
                      setRaw={(rid, val) => {
                        setRaw((m) => ({ ...m, [rid]: val }));
                        if (bundle.parameters[bundle.results.find((r) => r.id === rid)?.parameter_id ?? ""]?.formula) setManual((m) => new Set(m).add(rid));
                      }}
                      resetToFormula={(rid) => {
                        setManual((m) => {
                          const n = new Set(m);
                          n.delete(rid);
                          return n;
                        });
                      }}
                      differential={differentials.get(test.id) ?? null}
                      register={(rid, el) => (inputs.current[rid] = el)}
                      onEnter={focusNext}
                    />
                  ))}
                </TBody>
              </Table>
            </Card>
            );
          })}

          <div ref={saveBar} className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 backdrop-blur lg:left-64">
            <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
              <p className="text-[0.9375rem] text-fg-muted" aria-live="polite">
                {saveState.kind === "saving" ? <b className="text-fg">Saving… · </b> : saveState.kind === "failed" ? (
                  <b className="text-danger">
                    Not saved: {saveState.msg} Your values are kept.{" "}
                    <button type="button" className="underline" onClick={() => void save()}>
                      Retry
                    </button>{" "}
                    ·{" "}
                  </b>
                ) : dirtyCount ? <b className="text-fg">{dirtyCount} unsaved · </b> : saveState.kind === "saved" ? <span className="text-success">Saved {saveState.at} · </span> : null}
                {filled.length}/{rows.length} entered · {rows.length - toVerify.length - pendingCount < 0 ? 0 : filled.length - toVerify.length} verified
                {pendingCount ? ` · ${pendingCount} blank (left off the report)` : ""}
                {diffProblem ? <b className="text-danger"> · Differential {differentialMessage(diffProblem)}</b> : null}
              </p>
              <div className="flex flex-wrap gap-3">
                <Button variant="secondary" size="lg" icon={<Save />} loading={busy === "save"} disabled={!dirtyCount} onClick={() => void save()}>
                  Save
                </Button>
                {v.status === "published" && !dirtyCount && !toVerify.length ? null : (
                  <Button size="lg" variant="accent" icon={<FileCheck2 />} loading={busy === "publish"} disabled={!filled.length} onClick={() => void publish()}>
                    {v.status === "published" ? "Publish corrected" : "Publish report"}
                  </Button>
                )}
              </div>
            </div>
          </div>
        </>
      ) : (
        <BillPanel key={`${bundle.invoice?.subtotal_inr}-${bundle.invoice?.discount_inr}`} bundle={bundle} onChanged={load} />
      )}

      {testsOpen ? (
        <ChangeTestsDrawer
          bundle={bundle}
          hasResults={(tid) => rows.some((x) => x.r.visit_test_id === tid && (x.r.status !== "pending" || x.raw.trim()))}
          saveTyped={persist}
          onClose={() => setTestsOpen(false)}
          onSaved={load}
        />
      ) : null}
      <EditDrawer open={editOpen} onClose={() => setEditOpen(false)} bundle={bundle} onSaved={load} />
      <HistoryDrawer open={historyOpen} onClose={() => setHistoryOpen(false)} bundle={bundle} />
      {callFor ? (
        <CriticalCallDrawer
          row={callFor}
          visitId={v.id}
          doctor={v.doctor_name ?? ""}
          onClose={() => setCallFor(null)}
          onSaved={async () => setCalls(await loadCriticalCalls(v.id))}
        />
      ) : null}
    </div>
  );
}

/* ---------- Result rows ---------- */

function SectionRows({
  title,
  rows,
  setRaw,
  resetToFormula,
  differential,
  register,
  onEnter,
  canEditVerified,
  showReference,
}: {
  title: string;
  rows: Row[];
  setRaw: (id: string, v: string) => void;
  resetToFormula: (id: string) => void;
  differential: { total: number; complete: boolean; ok: boolean; missing: number } | null;
  register: (id: string, el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null) => void;
  onEnter: (id: string, back?: boolean) => void;
  canEditVerified: boolean;
  showReference: boolean;
}) {
  const lastDiff = differential ? [...rows].reverse().find((x) => DIFFERENTIAL_CODES.includes(x.p.code))?.r.id : undefined;
  return (
    <>
      {title ? (
        <tr className="bg-surface-muted/40">
          <td colSpan={showReference ? 6 : 5} className="px-4 py-2 text-xs font-semibold uppercase tracking-wide text-accent">
            {title}
          </td>
        </tr>
      ) : null}
      {rows.map((x) => {
        const locked = x.r.status === "verified" && !canEditVerified;
        const p = x.p;
        const common = {
          id: `res-${x.r.id}`,
          "aria-label": p.name,
          disabled: locked,
          onKeyDown: (e: React.KeyboardEvent) => {
            // Enter moves to the next result, Shift+Enter back. Enter never releases a report.
            if (e.key === "Enter" && !(e.target instanceof HTMLTextAreaElement)) {
              e.preventDefault();
              onEnter(x.r.id, e.shiftKey);
            }
          },
        };
        const flagTone = x.flag === "LL" || x.flag === "HH" ? "danger" : x.flag ? "warning" : "neutral";
        return (
          <Fragment key={x.r.id}>
          <TR className={x.flag ? "bg-warning-soft/30" : undefined}>
            <TD>
              <span className="block font-medium">{p.print_name || p.name}</span>
            </TD>
            <TD>
              {p.result_type === "calculated" ? (
                <span className="font-semibold tabular" title={p.formula ?? undefined}>
                  {x.raw || <span className="text-fg-subtle">auto</span>}
                </span>
              ) : p.result_type === "option" ? (
                <Select {...common} ref={(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null) => register(x.r.id, el)} value={x.shown} onChange={(e) => setRaw(x.r.id, e.target.value)} className="h-9">
                  <option value="">-</option>
                  {p.options.map((o) => (
                    <option key={o}>{o}</option>
                  ))}
                  {x.shown && !p.options.includes(x.shown) ? <option>{x.shown}</option> : null}
                </Select>
              ) : p.result_type === "memo" ? (
                <Textarea {...common} ref={(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null) => register(x.r.id, el)} rows={3} value={x.shown} onChange={(e) => setRaw(x.r.id, e.target.value)} />
              ) : (
                <Input
                  {...common}
                  ref={(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null) => register(x.r.id, el)}
                  inputMode={p.result_type === "numeric" ? "decimal" : "text"}
                  value={x.shown}
                  placeholder={p.formula && !locked ? "auto" : (p.default_value ?? "")}
                  title={p.formula ? `Auto-fill: ${p.formula}` : undefined}
                  onChange={(e) => setRaw(x.r.id, e.target.value)}
                  className={`h-9 tabular ${x.flag ? "font-semibold" : ""} ${x.auto ? "bg-surface-muted/60" : ""}`}
                />
              )}
              {p.result_type === "numeric" && p.formula && !locked ? (
                x.auto ? (
                  <p className="mt-1 text-[11px] text-fg-subtle">Auto-filled · type to use the analyser value</p>
                ) : (
                  <button type="button" tabIndex={-1} className="mt-1 text-[11px] text-accent hover:underline" onClick={() => resetToFormula(x.r.id)}>
                    Use calculated value
                  </button>
                )
              ) : null}
              {p.result_type === "numeric" && x.raw.trim() && x.num == null ? <p className="mt-1 text-xs text-warning">Saved as text, not a number</p> : null}
            </TD>
            <TD className="text-sm text-fg-subtle">{p.unit}</TD>
            {showReference ? <TD className="text-sm text-fg-subtle">{x.noReference ? "" : x.refText}</TD> : null}
            <TD className="text-sm text-fg-subtle">
              {x.prev ? (
                <span title={`${x.prev.lab_no} · ${new Date(x.prev.date).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}`}>
                  {x.prev.value_num != null ? Number(x.prev.value_num).toLocaleString("en-IN", { maximumFractionDigits: p.decimals }) : x.prev.value_text}
                  <span className="block text-[11px]">{new Date(x.prev.date).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "2-digit", timeZone: "Asia/Kolkata" })}</span>
                </span>
              ) : (
                <span aria-hidden="true">-</span>
              )}
            </TD>
            <TD>
              <span className="flex flex-col items-start gap-1">
                {x.flag ? <Badge tone={flagTone}>{flagLabel(x.flag)}</Badge> : null}
                {x.delta != null ? (
                  <Badge tone="warning">
                    {x.delta > 0 ? "+" : ""}
                    {x.delta}% since last
                  </Badge>
                ) : null}
              </span>
            </TD>
          </TR>
          {x.r.id === lastDiff && differential ? (
            <tr className={differential.ok ? "bg-success-soft/40" : "bg-danger-soft/50"}>
              <td colSpan={showReference ? 6 : 5} className="px-4 py-2 text-sm" aria-live="polite">
                <b className={differential.ok ? "text-success" : "text-danger"}>Differential total {differentialMessage(differential)}</b>
                {!differential.ok ? <span className="ml-2 text-fg-muted">Must be 100% before review or release.</span> : null}
              </td>
            </tr>
          ) : null}
          </Fragment>
        );
      })}
    </>
  );
}

/* ---------- Bill ---------- */

function BillPanel({ bundle, onChanged }: { bundle: VisitBundle; onChanged: () => Promise<void> }) {
  const { toast, confirm } = useFeedback();
  const inv = bundle.invoice;
  const [amount, setAmount] = useState(bundle.balance ? String(Math.abs(bundle.balance)) : "");
  // Money goes back the way it last came in.
  const paidBy = [...bundle.payments].reverse().find((p) => Number(p.amount_inr) > 0)?.mode ?? "cash";
  const [mode, setMode] = useState<PaymentMode>(bundle.balance < 0 ? paidBy : "cash");
  const [ref, setRef] = useState("");
  // Paid more than the bill: start on the refund.
  const [refund, setRefund] = useState(bundle.balance < 0);
  const [busy, setBusy] = useState(false);
  const [discount, setDiscount] = useState(inv ? String(Number(inv.discount_inr)) : "0");
  const [printing, setPrinting] = useState<"" | "letterhead" | "plain">("");

  if (!inv) return <Alert tone="warning">This visit has no bill.</Alert>;
  const paid = bundle.payments.reduce((s, p) => s + Number(p.amount_inr), 0);

  const record = async () => {
    const n = Number(amount);
    if (!n || n <= 0) {
      toast({ tone: "warning", title: "Enter an amount" });
      return;
    }
    if (!refund && n > bundle.balance) {
      toast({ tone: "warning", title: "That's more than the balance", description: `Balance is ${rupees(bundle.balance)}.` });
      return;
    }
    if (refund) {
      const ok = await confirm({ title: `Refund ${rupees(n)}?`, description: "Refunds are recorded in the ledger and can't be edited later.", confirmLabel: "Record refund", tone: "danger" });
      if (!ok) return;
    }
    setBusy(true);
    try {
      await addPayment(inv.id, refund ? -n : n, mode, ref.trim() || null);
      setAmount("");
      setRef("");
      setRefund(false);
      await onChanged();
      toast({ tone: "success", title: refund ? "Refund recorded" : "Payment recorded" });
    } catch (e) {
      toast({ tone: "danger", title: "Couldn't record it", description: e instanceof Error ? e.message : undefined });
    } finally {
      setBusy(false);
    }
  };

  const saveDiscount = async () => {
    const d = Math.max(0, Math.min(Number(discount) || 0, Number(inv.subtotal_inr)));
    const total = Number(inv.subtotal_inr) - d;
    // Already paid more than the new total: the extra goes back as a refund, so the bill still adds up.
    const back = Math.round((paid - total) * 100) / 100;
    if (back > 0) {
      const ok = await confirm({
        title: `Give back ${rupees(back)}?`,
        description: `${rupees(paid)} is already paid and the new total is ${rupees(total)}. The extra ${rupees(back)} is recorded as a refund (${PAYMENT_MODES.find((m) => m.value === paidBy)?.label}), so the bill shows ${rupees(total)} paid.`,
        confirmLabel: "Save discount and refund",
      });
      if (!ok) return;
    }
    setBusy(true);
    try {
      await updateInvoice(inv.id, { discount_inr: d });
      // If this fails, the bill shows the refund as still due and this panel opens on it.
      if (back > 0) await addPayment(inv.id, -back, paidBy, null);
      toast({ tone: "success", title: "Discount updated", description: back > 0 ? `${rupees(back)} refund recorded.` : undefined });
    } catch (e) {
      toast({ tone: "danger", title: "Couldn't update", description: e instanceof Error ? e.message : undefined });
    } finally {
      setBusy(false);
      await onChanged();
    }
  };

  // The bill as an A4 PDF, opened in a new tab to print or save.
  const printBill = async (letterhead: boolean) => {
    const win = window.open("", "_blank");
    setPrinting(letterhead ? "letterhead" : "plain");
    try {
      const bytes = await buildBillPdf(bundle, { letterhead });
      const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
      if (win) win.location.href = url;
      else window.open(url, "_blank");
      window.setTimeout(() => URL.revokeObjectURL(url), 120_000);
    } catch (e) {
      win?.close();
      toast({ tone: "danger", title: "Couldn't make the bill", description: e instanceof Error ? e.message : undefined });
    } finally {
      setPrinting("");
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
      <Card padded={false} className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-line px-5 py-3">
          <h2 className="font-semibold text-fg">Bill {inv.bill_no}</h2>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" icon={<Printer />} loading={printing === "letterhead"} disabled={printing !== ""} onClick={() => void printBill(true)}>
              Print bill
            </Button>
            <Button size="sm" variant="ghost" icon={<FileText />} loading={printing === "plain"} disabled={printing !== ""} onClick={() => void printBill(false)}>
              For letterhead paper
            </Button>
          </div>
        </div>
        <Table>
          <TBody>
            {bundle.tests.map((t) => (
              <TR key={t.id}>
                <TD className={t.status === "cancelled" ? "line-through text-fg-subtle" : ""}>{t.test_name}</TD>
                <TD className="text-right tabular">{rupees(Number(t.price_inr))}</TD>
              </TR>
            ))}
            <TR>
              <TD className="text-fg-muted">Subtotal</TD>
              <TD className="text-right tabular">{rupees(Number(inv.subtotal_inr))}</TD>
            </TR>
            <TR>
              <TD className="text-fg-muted">
                <div className="flex items-center gap-2">
                  Discount
                  <Input aria-label="Discount" inputMode="decimal" className="h-8 w-24" value={discount} onChange={(e) => setDiscount(e.target.value.replace(/[^\d.]/g, ""))} />
                  {Number(discount) !== Number(inv.discount_inr) ? (
                    <Button size="sm" variant="ghost" loading={busy} onClick={() => void saveDiscount()}>
                      Save
                    </Button>
                  ) : null}
                </div>
              </TD>
              <TD className="text-right tabular">-{rupees(Number(inv.discount_inr))}</TD>
            </TR>
            <TR>
              <TD className="font-semibold">Total</TD>
              <TD className="text-right text-lg font-semibold tabular">{rupees(Number(inv.total_inr))}</TD>
            </TR>
            {bundle.payments.map((p) => (
              <TR key={p.id}>
                <TD className="text-sm text-fg-muted">
                  {Number(p.amount_inr) < 0 ? "Refund" : "Paid"} · {PAYMENT_MODES.find((m) => m.value === p.mode)?.label}
                  {p.reference ? ` · ${p.reference}` : ""} · {new Date(p.received_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })}
                </TD>
                <TD className="text-right tabular text-sm">{rupees(Number(p.amount_inr))}</TD>
              </TR>
            ))}
            <TR>
              <TD className="font-semibold">{bundle.balance < 0 ? "To give back" : "Balance"}</TD>
              <TD className={`text-right text-lg font-semibold tabular ${bundle.balance ? "text-danger" : "text-success"}`}>{rupees(Math.abs(bundle.balance))}</TD>
            </TR>
          </TBody>
        </Table>
        {inv.bill_to === "account" ? <p className="px-5 py-3 text-sm text-fg-muted">Billed on account: {inv.account_name}</p> : null}
        {inv.discount_note ? <p className="px-5 pb-3 text-sm text-fg-muted">Discount reason: {inv.discount_note}</p> : null}
      </Card>

      <Card>
        <h2 className="flex items-center gap-2 font-semibold text-fg">
          <Wallet className="size-4 text-accent" aria-hidden="true" /> {refund ? "Record a refund" : "Receive payment"}
        </h2>
        <div className="mt-4 flex flex-col gap-3">
          <Field id="pay-amt" label="Amount (₹)">
            <Input id="pay-amt" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} />
          </Field>
          <Field id="pay-mode" label="Mode">
            <Select id="pay-mode" value={mode} onChange={(e) => setMode(e.target.value as PaymentMode)}>
              {PAYMENT_MODES.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="pay-ref" label="Reference" optional>
            <Input id="pay-ref" value={ref} onChange={(e) => setRef(e.target.value)} />
          </Field>
          <Button loading={busy} onClick={() => void record()} variant={refund ? "danger" : "primary"}>
            {refund ? "Record refund" : "Record payment"}
          </Button>
          <button type="button" onClick={() => setRefund((r) => !r)} className="self-start text-xs text-fg-subtle hover:text-fg">
            {refund ? "Back to receiving a payment" : "Record a refund instead"}
          </button>
          <p className="text-xs text-fg-subtle">Paid so far {rupees(paid)}. Payments can&apos;t be edited; correct mistakes with a refund.</p>
        </div>
      </Card>
    </div>
  );
}

/* ---------- Edit details ---------- */

function EditDrawer({ open, onClose, bundle, onSaved }: { open: boolean; onClose: () => void; bundle: VisitBundle; onSaved: () => Promise<void> }) {
  const { toast } = useFeedback();
  const v = bundle.visit;
  const [f, setF] = useState({
    patient_name: v.patient_name,
    age_years: v.age_years?.toString() ?? "",
    age_months: v.age_months?.toString() ?? "",
    age_days: v.age_days?.toString() ?? "",
    sex: v.sex,
    mobile: v.mobile ?? "",
    email: v.email ?? "",
    doctor_name: v.doctor_name ?? "",
    clinical_notes: v.clinical_notes ?? "",
  });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (f.patient_name.trim().length < 2) return toast({ tone: "warning", title: "Enter the name" });
    if (f.mobile && !isValidIndianMobile(f.mobile)) return toast({ tone: "warning", title: "Check the mobile number" });
    setBusy(true);
    try {
      await updateVisit(v.id, {
        // Title follows the sex: no title gets Mr. / Mrs., and changing Male <-> Female swaps it.
        patient_name: withTitle(f.patient_name.trim(), f.sex, titleYears(f.age_years, f.age_months, f.age_days), "opposite"),
        age_years: f.age_years ? Number(f.age_years) : null,
        age_months: f.age_months ? Number(f.age_months) : null,
        age_days: f.age_days ? Number(f.age_days) : null,
        sex: f.sex,
        mobile: f.mobile ? normalizeIndianMobile(f.mobile) : null,
        email: f.email.trim().toLowerCase() || null,
        doctor_name: f.doctor_name.trim() || null,
        clinical_notes: f.clinical_notes.trim() || null,
      });
      await onSaved();
      onClose();
      toast({ tone: "success", title: "Details updated", description: "Normal ranges follow the new age and sex when results are next saved." });
    } catch (e) {
      toast({ tone: "danger", title: "Couldn't update", description: e instanceof Error ? e.message : undefined });
    } finally {
      setBusy(false);
    }
  };
  const set = (k: keyof typeof f, val: string) => setF((x) => ({ ...x, [k]: val }));
  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Edit details"
      subtitle={v.lab_no}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={busy} onClick={() => void save()}>
            Save
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <Field id="ed-name" label="Name">
          <Input id="ed-name" value={f.patient_name} onChange={(e) => set("patient_name", e.target.value)} />
        </Field>
        <div className="grid grid-cols-3 gap-2">
          <Field id="ed-y" label="Years">
            <Input id="ed-y" inputMode="numeric" value={f.age_years} onChange={(e) => set("age_years", e.target.value.replace(/\D/g, ""))} />
          </Field>
          <Field id="ed-m" label="Months">
            <Input id="ed-m" inputMode="numeric" value={f.age_months} onChange={(e) => set("age_months", e.target.value.replace(/\D/g, ""))} />
          </Field>
          <Field id="ed-d" label="Days">
            <Input id="ed-d" inputMode="numeric" value={f.age_days} onChange={(e) => set("age_days", e.target.value.replace(/\D/g, ""))} />
          </Field>
        </div>
        <Field id="ed-sex" label="Sex">
          <Select id="ed-sex" value={f.sex} onChange={(e) => set("sex", e.target.value)}>
            <option value="female">Female</option>
            <option value="male">Male</option>
            <option value="other">Other</option>
          </Select>
        </Field>
        <Field id="ed-mobile" label="Mobile">
          <Input id="ed-mobile" inputMode="tel" value={f.mobile} onChange={(e) => set("mobile", e.target.value)} />
        </Field>
        <Field id="ed-email" label="Email" optional>
          <Input id="ed-email" type="email" value={f.email} onChange={(e) => set("email", e.target.value)} />
        </Field>
        <Field id="ed-doc" label="Referred by" optional>
          <Input id="ed-doc" value={f.doctor_name} onChange={(e) => set("doctor_name", e.target.value)} />
        </Field>
        <Field id="ed-notes" label="Clinical notes" optional>
          <Textarea id="ed-notes" rows={3} value={f.clinical_notes} onChange={(e) => set("clinical_notes", e.target.value)} />
        </Field>
      </div>
    </Drawer>
  );
}

/* ---------- History ---------- */

function HistoryDrawer({ open, onClose, bundle }: { open: boolean; onClose: () => void; bundle: VisitBundle }) {
  const [items, setItems] = useState<Array<{ id: number; result_id: string; old_value: string | null; new_value: string | null; old_status: string | null; new_status: string | null; changed_at: string }> | null>(null);
  useEffect(() => {
    if (!open) return;
    void (async () => {
      const ids = bundle.results.map((r) => r.id);
      const { data } = await staffSupabase.from("lab_result_history").select("*").in("result_id", ids).order("changed_at", { ascending: false }).limit(200);
      setItems((data ?? []) as never);
    })();
  }, [open, bundle.results]);
  const name = (rid: string) => {
    const r = bundle.results.find((x) => x.id === rid);
    return r ? (bundle.parameters[r.parameter_id]?.name ?? "Result") : "Result";
  };
  return (
    <Drawer open={open} onClose={onClose} title="Result history" subtitle="Every entry, verification and correction">
      {!items ? (
        <Skeleton className="h-40 w-full" />
      ) : items.length === 0 ? (
        <p className="text-sm text-fg-muted">No changes recorded yet.</p>
      ) : (
        <ol className="flex flex-col gap-3">
          {items.map((h) => (
            <li key={h.id} className="rounded-md border border-line p-3 text-sm">
              <p className="font-medium text-fg">{name(h.result_id)}</p>
              <p className="text-fg-muted">
                {h.old_value !== h.new_value ? (
                  <>
                    {h.old_value ?? "blank"} → <b className="text-fg">{h.new_value ?? "blank"}</b>
                  </>
                ) : (
                  <>
                    {h.old_status} → <b className="text-fg">{h.new_status}</b>
                  </>
                )}
              </p>
              <p className="text-xs text-fg-subtle">{new Date(h.changed_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}</p>
            </li>
          ))}
        </ol>
      )}
    </Drawer>
  );
}

/* ---------- Critical-value call ---------- */

function CriticalCallDrawer({ row, visitId, doctor, onClose, onSaved }: { row: Row; visitId: string; doctor: string; onClose: () => void; onSaved: () => Promise<void> }) {
  const { toast } = useFeedback();
  const [f, setF] = useState({ informed_name: doctor, informed_role: doctor ? "doctor" : "patient", phone: "", method: "call", read_back: true, note: "" });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (f.informed_name.trim().length < 2) return toast({ tone: "warning", title: "Enter who you told" });
    setBusy(true);
    try {
      if (row.r.status !== "verified" && row.raw.trim() === "") throw new Error("Enter the result first.");
      await logCriticalCall({
        result_id: row.r.id,
        visit_id: visitId,
        informed_name: f.informed_name.trim(),
        informed_role: f.informed_role,
        phone: f.phone.trim() || null,
        method: f.method,
        read_back: f.read_back,
        note: f.note.trim() || null,
      });
      await onSaved();
      toast({ tone: "success", title: "Call recorded" });
      onClose();
    } catch (e) {
      toast({ tone: "danger", title: "Couldn't save", description: e instanceof Error ? e.message : undefined });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Drawer
      open
      onClose={onClose}
      title="Log a critical-value call"
      subtitle={`${row.p.name}: ${row.raw} ${row.p.unit ?? ""} (${flagLabel(row.flag)})`}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={busy} onClick={() => void save()}>
            Save record
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <Field id="cc-name" label="Who you told">
          <Input id="cc-name" value={f.informed_name} onChange={(e) => setF((x) => ({ ...x, informed_name: e.target.value }))} placeholder="Dr. … or the patient's name" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field id="cc-role" label="They are">
            <Select id="cc-role" value={f.informed_role} onChange={(e) => setF((x) => ({ ...x, informed_role: e.target.value }))}>
              <option value="doctor">Referring doctor</option>
              <option value="patient">Patient</option>
              <option value="relative">Relative</option>
              <option value="nurse">Nurse or hospital staff</option>
              <option value="other">Other</option>
            </Select>
          </Field>
          <Field id="cc-method" label="How">
            <Select id="cc-method" value={f.method} onChange={(e) => setF((x) => ({ ...x, method: e.target.value }))}>
              <option value="call">Phone call</option>
              <option value="whatsapp">WhatsApp</option>
              <option value="in_person">In person</option>
              <option value="other">Other</option>
            </Select>
          </Field>
        </div>
        <Field id="cc-phone" label="Number called" optional>
          <Input id="cc-phone" inputMode="tel" value={f.phone} onChange={(e) => setF((x) => ({ ...x, phone: e.target.value }))} />
        </Field>
        <label className="flex items-start gap-2.5 text-sm text-fg">
          <input type="checkbox" className="mt-0.5 size-4 accent-[var(--color-primary)]" checked={f.read_back} onChange={(e) => setF((x) => ({ ...x, read_back: e.target.checked }))} />
          <span>
            They repeated the result back correctly
            <span className="block text-xs text-fg-subtle">Read-back confirms the value was heard right.</span>
          </span>
        </label>
        <Field id="cc-note" label="Note" optional>
          <Textarea id="cc-note" rows={2} value={f.note} onChange={(e) => setF((x) => ({ ...x, note: e.target.value }))} />
        </Field>
        <p className="text-xs text-fg-subtle">This record is permanent. It can&apos;t be edited or deleted.</p>
      </div>
    </Drawer>
  );
}

/** A different order always starts from scratch, so nothing of the last patient's order can stay on screen. */
function VisitForId() {
  const id = useSearchParams().get("id") ?? "";
  return <VisitInner key={id} />;
}

export default function LabVisitPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full" />}>
      <VisitForId />
    </Suspense>
  );
}
