"use client";

import { Fragment, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, BadgeCheck, Ban, Copy, PhoneCall, Eye, FileCheck2, History, MessageCircle, Pencil, Printer, RotateCcw, Save, TestTube2, Wallet } from "lucide-react";
import { Alert, Badge, Button, Card, Drawer, Field, Input, Segmented, Select, Skeleton, Table, TBody, TD, TH, THead, TR, Textarea, useFeedback } from "@/components/ds";
import {
  addPayment,
  bigChange,
  isPathologist,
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
import { ageInDays, DIFFERENTIAL_CODES, differentialMessage, differentialTotal, evaluateFormula, flagFor, flagLabel, formatAge, formatNumber, formulaContext, parseNumeric, pickRange, rangeText, rupees, type Flag } from "@/lib/lab/logic";
import { buildReportPdf } from "@/lib/lab/reportPdf";
import { PAYMENT_MODES, VISIT_STATUS, type LabParameter, type LabResult, type PaymentMode } from "@/lib/lab/types";
import { staffSupabase } from "@/lib/supabase/staffClient";
import { whatsappLink } from "@/lib/staff";
import { SampleLabelsButton } from "@/components/lab/SampleLabels";
import { siteConfig } from "@/config/site";
import { isValidIndianMobile, normalizeIndianMobile } from "@/lib/utils";

type Row = {
  r: LabResult;
  p: LabParameter;
  raw: string;
  num: number | null;
  flag: Flag;
  refText: string;
  refLow: number | null;
  refHigh: number | null;
  dirty: boolean;
  /** Filled by its auto-fill formula (staff can type over it). */
  auto: boolean;
  prev: PreviousResult | null;
  delta: number | null;
};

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
 */
function deriveValues(base: Pair[], text: Record<string, string>, autoFill: (id: string) => boolean, ctx: Record<string, number>) {
  const byCode: Record<string, number | null> = { ...ctx };
  const formulaRows = base.filter(({ r, p }) => p.formula && (p.result_type === "calculated" || (p.result_type === "numeric" && autoFill(r.id))));
  const ids = new Set(formulaRows.map((x) => x.r.id));
  for (const { r, p } of base) {
    if (!ids.has(r.id) && p.result_type !== "calculated") byCode[p.code] = parseNumeric(text[r.id] ?? "");
  }
  const out: Record<string, number | null> = {};
  for (let pass = 0; pass < 4; pass++) {
    for (const { r, p } of formulaRows) {
      let n: number | null = null;
      try {
        n = evaluateFormula(p.formula!, byCode);
      } catch {
        n = null;
      }
      if (n != null) n = Number(n.toFixed(p.decimals));
      out[r.id] = n;
      byCode[p.code] = n;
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
  const [comments, setComments] = useState<Record<string, string>>({});
  const [pathologist, setPathologist] = useState(false);
  const [busy, setBusy] = useState<"" | "save" | "verify" | "publish" | "preview" | "reopen">("");
  const [published, setPublished] = useState<{ reportNumber: string; token: string } | null>(null);
  const [centreName, setCentreName] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [previous, setPrevious] = useState<Record<string, PreviousResult>>({});
  const [calls, setCalls] = useState<CriticalCall[]>([]);
  // Spec rule 3: show the saved state on screen.
  const [saveState, setSaveState] = useState<{ kind: "idle" | "saving" | "saved" | "failed"; at?: string; msg?: string }>({ kind: "idle" });
  const [callFor, setCallFor] = useState<Row | null>(null);
  const inputs = useRef<Record<string, HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null>>({});

  const load = useCallback(async () => {
    if (!id) {
      setError("No visit chosen. Open one from the worklist.");
      return;
    }
    try {
      const b = await loadVisit(id);
      setBundle(b);
      setRaw(Object.fromEntries(b.results.map((r) => [r.id, initialRaw(r, b.parameters[r.parameter_id])])));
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
    void isPathologist().then(setPathologist);
  }, [load]);

  const v = bundle?.visit;
  const ageDays = v ? ageInDays(v.age_years, v.age_months, v.age_days) : 0;

  /* ---------- Derived rows (ranges, flags, calculations) ---------- */

  const rows: Row[] = useMemo(() => {
    if (!bundle || !v) return [];
    const base = bundle.results.map((r) => ({ r, p: bundle.parameters[r.parameter_id] })).filter((x): x is Pair => Boolean(x.p));
    const autoFill = (rid: string) => !manual.has(rid);
    const calc = deriveValues(base, raw, autoFill, formulaContext(ageDays, v.sex));
    return base.map(({ r, p }) => {
      let text = raw[r.id] ?? "";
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
        num,
        flag,
        refText: rangeText(range, p.decimals),
        refLow: range?.low ?? null,
        refHigh: range?.high ?? null,
        dirty: text !== original || (comments[r.id] ?? "") !== (r.comment ?? ""),
        auto,
        prev: previous[p.id] ?? null,
        delta: bigChange(num, previous[p.id]?.value_num ?? null),
      };
    });
  }, [bundle, v, raw, manual, comments, ageDays, previous]);

  const dirtyCount = rows.filter((x) => x.dirty && x.r.status !== "verified").length;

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
  const allVerified = filled.length > 0 && toVerify.length === 0 && dirtyCount === 0;

  /* ---------- Actions ---------- */

  const persist = async () => {
    const changed = rows.filter((x) => x.r.status !== "verified" && (x.dirty || (x.p.result_type === "calculated" && x.raw !== initialRaw(x.r, x.p))));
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

  // Staff hand the report to the pathologist's review queue.
  const sendForReview = async () => {
    if (blockForDifferential()) return;
    const blanks = rows.filter((x) => !x.raw.trim() && x.p.result_type !== "calculated").length;
    if (blanks) {
      const ok = await confirm({
        title: `${blanks} result${blanks === 1 ? " is" : "s are"} blank`,
        description: "Blank results are left off the report. Send the rest for review anyway?",
        confirmLabel: "Send for review",
        cancelLabel: "Keep entering",
      });
      if (!ok) return;
    }
    setBusy("save");
    setSaveState({ kind: "saving" });
    try {
      await persist();
      await load();
      setSaveState({ kind: "saved", at: stamp() });
      toast({ tone: "success", title: "Sent for review", description: "It's in the pathologist's Review and sign-off queue." });
    } catch (e) {
      setSaveState({ kind: "failed", msg: e instanceof Error ? e.message : "Couldn't save." });
    } finally {
      setBusy("");
    }
  };

  const verify = async () => {
    if (blockForDifferential()) return;
    const critical = filled.filter((x) => x.flag === "LL" || x.flag === "HH");
    const jumps = filled.filter((x) => x.delta != null && x.r.status !== "verified");
    const notes = [
      critical.length ? `${critical.length} critical value${critical.length === 1 ? "" : "s"}: ${critical.map((x) => x.p.name).join(", ")}. Make sure the referring doctor is informed.` : "",
      jumps.length ? `Big change since the last report: ${jumps.map((x) => `${x.p.name} (${x.delta! > 0 ? "+" : ""}${x.delta}%)`).join(", ")}. Check the sample and entry.` : "",
    ].filter(Boolean);
    const ok = await confirm({
      title: `Verify ${toVerify.length} result${toVerify.length === 1 ? "" : "s"}?`,
      description: notes.length ? notes.join(" ") : "Verified results are signed in your name and can only be changed by a pathologist.",
      confirmLabel: "Verify",
    });
    if (!ok) return;
    setBusy("verify");
    try {
      await persist();
      const fresh = await loadVisit(id);
      const ids = fresh.results.filter((r) => r.status === "entered").map((r) => r.id);
      await setResultStatus(ids, "verified");
      const after = await loadVisit(id);
      if (after.results.every((r) => r.status === "verified" || (r.value_num == null && !r.value_text))) await updateVisit(id, { status: "ready" });
      await load();
      toast({ tone: "success", title: "Results verified" });
    } catch (e) {
      toast({ tone: "danger", title: "Couldn't verify", description: e instanceof Error ? e.message : undefined });
    } finally {
      setBusy("");
    }
  };

  const reopen = async () => {
    const ok = await confirm({
      title: "Reopen verified results for correction?",
      description: "They go back to unverified. Every change is kept in the history, and the report must be verified and published again.",
      confirmLabel: "Reopen",
      tone: "danger",
    });
    if (!ok || !bundle) return;
    setBusy("reopen");
    try {
      await setResultStatus(bundle.results.filter((r) => r.status === "verified").map((r) => r.id), "entered");
      await updateVisit(id, { status: "in_progress" });
      await load();
    } catch (e) {
      toast({ tone: "danger", title: "Couldn't reopen", description: e instanceof Error ? e.message : undefined });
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

  const preview = async () => {
    if (!bundle) return;
    setBusy("preview");
    const win = window.open("", "_blank");
    try {
      if (dirtyCount) await persist();
      const b = dirtyCount ? await loadVisit(id) : bundle;
      const bytes = await pdfFor(b, !allVerified);
      const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
      if (win) win.location.href = url;
      else window.location.href = url;
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) {
      win?.close();
      toast({ tone: "danger", title: "Couldn't build the PDF", description: e instanceof Error ? e.message : undefined });
    } finally {
      setBusy("");
    }
  };

  const publish = async () => {
    if (!bundle) return;
    if (!bundle.visit.mobile) {
      toast({ tone: "warning", title: "Add a mobile number first", description: "The report link is sent to the patient's mobile." });
      setEditOpen(true);
      return;
    }
    const again = bundle.visit.status === "published";
    const ok = await confirm({
      title: again ? "Publish a corrected report?" : "Publish this report?",
      description: again
        ? "A new report and link are created. Revoke the old link from Reports if it should stop working."
        : `It appears in the patient's account and gets a secure link for ${normalizeIndianMobile(bundle.visit.mobile)}.`,
      confirmLabel: "Publish",
    });
    if (!ok) return;
    setBusy("publish");
    try {
      const bytes = await pdfFor(bundle, false);
      const label = bundle.tests.filter((t) => t.status !== "cancelled").map((t) => t.test_name).join(", ");
      const res = await publishReport(bundle, bytes, label.length > 120 ? `${label.slice(0, 117)}...` : label);
      setPublished({ reportNumber: res.reportNumber, token: res.token });
      await load();
      toast({ tone: "success", title: "Report published", description: res.reportNumber });
    } catch (e) {
      toast({ tone: "danger", title: "Couldn't publish", description: e instanceof Error ? e.message : undefined });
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
          ? "It drops out of the worklist, insights and reagent counts. The published report link still works: revoke it on the Reports page if needed. Payments stay in the ledger; refund them on the Bill tab."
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

  const markCollected = async () => {
    await updateVisit(id, { collected_at: new Date().toISOString(), status: "collected" });
    await load();
  };

  /* ---------- Render ---------- */

  if (error) {
    return (
      <div className="flex flex-col gap-4">
        <Button href="/admin/lab" variant="ghost" size="sm" icon={<ArrowLeft />} className="self-start">
          Worklist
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
  const reportMsg = published
    ? `Hello ${v.patient_name}, your report from Nova Diagnostics is ready.\n\nReport No: ${published.reportNumber}\n\nDownload report:\nhttps://novadiagnosticslab.com/r/?t=${published.token}\n\nNova Diagnostics\n${siteConfig.displayPhone}`
    : "";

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
    if (next) inputs.current[next]?.focus();
  };

  return (
    <div className="flex flex-col gap-6 pb-24">
      <div className="flex flex-col gap-3">
        <Button href="/admin/lab" variant="ghost" size="sm" icon={<ArrowLeft />} className="self-start">
          Worklist
        </Button>
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-mono text-2xl font-semibold tracking-tight text-fg">{v.lab_no}</h1>
              <Badge tone={status.tone} dot>
                {status.label}
              </Badge>
              {v.priority === "urgent" ? <Badge tone="danger">Urgent</Badge> : null}
            </div>
            <p className="mt-1 text-lg font-medium text-fg">{v.patient_name}</p>
            <p className="text-sm text-fg-subtle">
              {formatAge(v.age_years, v.age_months, v.age_days)} · {v.sex} · {v.mobile ? normalizeIndianMobile(v.mobile) : "no mobile"} · Ref: {v.doctor_name || "Walk-in / No referrer"}
              {centreName ? ` · ${centreName}` : ""}
            </p>
            {v.clinical_notes ? <p className="mt-1 text-sm text-fg-muted">Notes: {v.clinical_notes}</p> : null}
          </div>
          <div className="flex flex-wrap gap-2">
            {!v.collected_at ? (
              <Button variant="secondary" size="sm" icon={<TestTube2 />} onClick={() => void markCollected()}>
                Mark sample collected
              </Button>
            ) : null}
            <SampleLabelsButton visit={v} tests={bundle.tests} />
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

      {published ? (
        <Alert
          tone="success"
          title={`Published as ${published.reportNumber}`}
          action={
            <div className="flex flex-wrap gap-2">
              <Button size="sm" href={whatsappLink(v.mobile ?? "", reportMsg) ?? undefined} icon={<MessageCircle />}>
                Send on WhatsApp
              </Button>
              <Button
                size="sm"
                variant="secondary"
                icon={<Copy />}
                onClick={() => {
                  void navigator.clipboard.writeText(reportMsg);
                  toast({ tone: "success", title: "Message copied" });
                }}
              >
                Copy message
              </Button>
            </div>
          }
        >
          It&apos;s in the patient&apos;s account and on the Reports page.
        </Alert>
      ) : v.status === "published" ? (
        <Alert tone="success" title="Published">
          {v.published_at ? `On ${new Date(v.published_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}. ` : ""}Share or re-send the link from the Reports page.
        </Alert>
      ) : null}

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
          <datalist id="preset-remarks">
            {[
              "Repeated and confirmed.",
              "Please correlate clinically.",
              "Sample haemolysed. Repeat sample advised.",
              "Lipaemic sample.",
              "Kindly repeat after 2 weeks.",
              "Value rechecked on a fresh sample.",
            ].map((r) => (
              <option key={r} value={r} />
            ))}
          </datalist>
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
          {groups.map(({ test, sections }) => (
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
                    <TH>Reference</TH>
                    <TH>Previous</TH>
                    <TH>Flag</TH>
                  </tr>
                </THead>
                <TBody>
                  {sections.map((s, si) => (
                    <SectionRows
                      key={`${test.id}-${si}`}
                      title={sections.length > 1 || s.title !== test.test_name ? s.title : ""}
                      rows={s.rows}
                      raw={raw}
                      comments={comments}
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
                      setComment={(rid, val) => setComments((m) => ({ ...m, [rid]: val }))}
                      register={(rid, el) => (inputs.current[rid] = el)}
                      onEnter={focusNext}
                    />
                  ))}
                </TBody>
              </Table>
            </Card>
          ))}

          <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 backdrop-blur lg:left-64">
            <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
              <p className="text-sm text-fg-muted" aria-live="polite">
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
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" size="sm" icon={<Eye />} loading={busy === "preview"} onClick={() => void preview()}>
                  Preview PDF
                </Button>
                <Button variant="secondary" size="sm" icon={<Save />} loading={busy === "save"} disabled={!dirtyCount} onClick={() => void save()}>
                  Save
                </Button>
                {pathologist && bundle.results.some((r) => r.status === "verified") ? (
                  <Button variant="ghost" size="sm" icon={<RotateCcw />} loading={busy === "reopen"} onClick={() => void reopen()}>
                    Reopen
                  </Button>
                ) : null}
                {toVerify.length || dirtyCount ? (
                  pathologist ? (
                    <Button size="sm" icon={<BadgeCheck />} loading={busy === "verify"} onClick={() => void verify()}>
                      Verify {toVerify.length || ""}
                    </Button>
                  ) : (
                    <Button size="sm" icon={<BadgeCheck />} loading={busy === "save"} onClick={() => void sendForReview()}>
                      Send for review
                    </Button>
                  )
                ) : null}
                {allVerified ? (
                  <Button size="sm" variant="accent" icon={<FileCheck2 />} loading={busy === "publish"} onClick={() => void publish()}>
                    {v.status === "published" ? "Publish corrected" : "Publish report"}
                  </Button>
                ) : null}
              </div>
            </div>
          </div>
        </>
      ) : (
        <BillPanel bundle={bundle} onChanged={load} />
      )}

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
  raw,
  comments,
  setRaw,
  resetToFormula,
  differential,
  setComment,
  register,
  onEnter,
}: {
  title: string;
  rows: Row[];
  raw: Record<string, string>;
  comments: Record<string, string>;
  setRaw: (id: string, v: string) => void;
  resetToFormula: (id: string) => void;
  differential: { total: number; complete: boolean; ok: boolean; missing: number } | null;
  setComment: (id: string, v: string) => void;
  register: (id: string, el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null) => void;
  onEnter: (id: string, back?: boolean) => void;
}) {
  const [openComment, setOpenComment] = useState<string | null>(null);
  const lastDiff = differential ? [...rows].reverse().find((x) => DIFFERENTIAL_CODES.includes(x.p.code))?.r.id : undefined;
  return (
    <>
      {title ? (
        <tr className="bg-surface-muted/40">
          <td colSpan={6} className="px-4 py-2 text-xs font-semibold uppercase tracking-wide text-accent">
            {title}
          </td>
        </tr>
      ) : null}
      {rows.map((x) => {
        const locked = x.r.status === "verified";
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
              <span className="block font-mono text-[11px] text-fg-subtle">
                {p.code}
                {locked ? " · verified" : x.r.status === "entered" ? " · entered" : ""}
              </span>
              {openComment === x.r.id || comments[x.r.id] ? (
                <Input
                  list="preset-remarks"
                  className="mt-1.5 h-8 text-xs"
                  placeholder="Comment printed under this result"
                  aria-label={`Comment for ${p.name}`}
                  disabled={locked}
                  value={comments[x.r.id] ?? ""}
                  onChange={(e) => setComment(x.r.id, e.target.value)}
                />
              ) : !locked ? (
                <button type="button" onClick={() => setOpenComment(x.r.id)} className="mt-0.5 text-xs text-fg-subtle hover:text-accent">
                  + comment
                </button>
              ) : null}
            </TD>
            <TD>
              {p.result_type === "calculated" ? (
                <span className="font-semibold tabular" title={p.formula ?? undefined}>
                  {x.raw || <span className="text-fg-subtle">auto</span>}
                </span>
              ) : p.result_type === "option" ? (
                <Select {...common} ref={(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null) => register(x.r.id, el)} value={raw[x.r.id] ?? ""} onChange={(e) => setRaw(x.r.id, e.target.value)} className="h-9">
                  <option value="">-</option>
                  {p.options.map((o) => (
                    <option key={o}>{o}</option>
                  ))}
                  {raw[x.r.id] && !p.options.includes(raw[x.r.id]) ? <option>{raw[x.r.id]}</option> : null}
                </Select>
              ) : p.result_type === "memo" ? (
                <Textarea {...common} ref={(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null) => register(x.r.id, el)} rows={3} value={raw[x.r.id] ?? ""} onChange={(e) => setRaw(x.r.id, e.target.value)} />
              ) : (
                <Input
                  {...common}
                  ref={(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null) => register(x.r.id, el)}
                  inputMode={p.result_type === "numeric" ? "decimal" : "text"}
                  value={x.auto ? x.raw : (raw[x.r.id] ?? "")}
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
                  <button type="button" className="mt-1 text-[11px] text-accent hover:underline" onClick={() => resetToFormula(x.r.id)}>
                    Use calculated value
                  </button>
                )
              ) : null}
              {p.result_type === "numeric" && x.raw.trim() && x.num == null ? <p className="mt-1 text-xs text-warning">Saved as text, not a number</p> : null}
            </TD>
            <TD className="text-sm text-fg-subtle">{p.unit}</TD>
            <TD className="text-sm text-fg-subtle">{x.refText}</TD>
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
              <td colSpan={6} className="px-4 py-2 text-sm" aria-live="polite">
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
  const [amount, setAmount] = useState(bundle.balance > 0 ? String(bundle.balance) : "");
  const [mode, setMode] = useState<PaymentMode>("cash");
  const [ref, setRef] = useState("");
  const [refund, setRefund] = useState(false);
  const [busy, setBusy] = useState(false);
  const [discount, setDiscount] = useState(inv ? String(Number(inv.discount_inr)) : "0");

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
    try {
      await updateInvoice(inv.id, { discount_inr: d });
      await onChanged();
      toast({ tone: "success", title: "Discount updated" });
    } catch (e) {
      toast({ tone: "danger", title: "Couldn't update", description: e instanceof Error ? e.message : undefined });
    }
  };

  const print = () => {
    document.body.classList.add("print-receipt");
    window.print();
    window.setTimeout(() => document.body.classList.remove("print-receipt"), 500);
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
      <Card padded={false} className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-line px-5 py-3">
          <h2 className="font-semibold text-fg">Bill {inv.bill_no}</h2>
          <Button size="sm" variant="secondary" icon={<Printer />} onClick={print}>
            Print receipt
          </Button>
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
                    <Button size="sm" variant="ghost" onClick={() => void saveDiscount()}>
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
              <TD className="font-semibold">Balance</TD>
              <TD className={`text-right text-lg font-semibold tabular ${bundle.balance > 0 ? "text-danger" : "text-success"}`}>{rupees(bundle.balance)}</TD>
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

      <div id="print-area" className="hidden print:block">
        <div className="mx-auto max-w-[80mm] font-sans text-[11px] leading-snug text-black">
          <p className="text-center text-sm font-bold">{siteConfig.businessName}</p>
          <p className="text-center">{siteConfig.address}</p>
          <p className="text-center">{siteConfig.displayPhone}</p>
          <hr className="my-2 border-black" />
          <p>
            Bill: <b>{inv.bill_no}</b> · Lab no: <b>{bundle.visit.lab_no}</b>
          </p>
          <p>
            {bundle.visit.patient_name} · {formatAge(bundle.visit.age_years, bundle.visit.age_months, bundle.visit.age_days)} · {bundle.visit.sex}
          </p>
          <hr className="my-2 border-black" />
          {bundle.tests.filter((t) => t.status !== "cancelled").map((t) => (
            <p key={t.id} className="flex justify-between gap-2">
              <span>{t.test_name}</span>
              <span>{rupees(Number(t.price_inr))}</span>
            </p>
          ))}
          <hr className="my-2 border-black" />
          <p className="flex justify-between">
            <span>Discount</span>
            <span>-{rupees(Number(inv.discount_inr))}</span>
          </p>
          <p className="flex justify-between font-bold">
            <span>Total</span>
            <span>{rupees(Number(inv.total_inr))}</span>
          </p>
          <p className="flex justify-between">
            <span>Paid</span>
            <span>{rupees(paid)}</span>
          </p>
          <p className="flex justify-between font-bold">
            <span>Balance</span>
            <span>{rupees(bundle.balance)}</span>
          </p>
        </div>
      </div>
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
    if (!f.age_years && !f.age_months && !f.age_days) return toast({ tone: "warning", title: "Enter the age" });
    setBusy(true);
    try {
      await updateVisit(v.id, {
        patient_name: f.patient_name.trim(),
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

export default function LabVisitPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full" />}>
      <VisitInner />
    </Suspense>
  );
}
