/**
 * Keeps reports already made in step with the test master.
 *
 * A saved result holds its own copy of the wording, unit, normal range and
 * flag, and a released report is a stored PDF. So when a parameter, panel or
 * test changes, both have to be brought up to date:
 *
 * 1. plan*()      works out which saved results and reports the change reaches, before anything is saved;
 * 2. queueUpdate() stores that work in the browser once the test master is saved;
 * 3. runUpdates() changes the results, then builds each released PDF again.
 *
 * The work is kept in localStorage until it is done, so leaving or closing the
 * page only pauses it: the next staff page carries on (see ReportUpdates).
 *
 * Never changed: the numbers measured, prices and bills, revoked reports and
 * uploaded PDFs. A new formula applies to results entered from then on.
 */
import { staffSupabase as db } from "@/lib/supabase/staffClient";
import { explain, LabError, loadVisit, type Master } from "./api";
import { ageInDays, flagFor, hidesReference, pickRange, rangeText, type RangeRow } from "./logic";
import type { LabPanel, LabParameter, LabResult, LabTest, LabVisit } from "./types";

type Was = Partial<Pick<LabResult, "value_text" | "value_num">>;
/** was: only change rows that still hold this value, so a result corrected meanwhile is never overwritten. */
type Patch = { table: "lab_results" | "lab_visit_tests"; set: Record<string, unknown>; ids: string[]; was?: Was };
type Change = { id: string; set: Record<string, unknown>; was?: Was };
export type Rename = { from: string; to: string };
export type UpdatePlan = {
  patches: Patch[];
  /** Orders whose released PDF is built again. */
  visits: string[];
  /** Picklist wording that changes, with how many saved results have it. */
  renamed: Array<Rename & { count: number }>;
  /** Choices taken off the list that saved results still have, with no clear replacement. */
  kept: Array<{ value: string; count: number }>;
  /** Saved results whose high / low / abnormal mark changes. */
  reflagged: number;
};

type VisitBits = Pick<LabVisit, "id" | "sex" | "age_years" | "age_months" | "age_days" | "status" | "report_id"> & { reports?: { status: string } | null };
type ResultRow = Pick<LabResult, "id" | "visit_id" | "visit_test_id" | "parameter_id" | "panel_id" | "position" | "value_text" | "value_num" | "unit" | "ref_low" | "ref_high" | "ref_text" | "flag" | "entered_at"> & { entered_by: string | null; lab_visits: VisitBits };

const RESULT_COLUMNS = "id, visit_id, visit_test_id, parameter_id, panel_id, position, value_text, value_num, unit, ref_low, ref_high, ref_text, flag, entered_by, entered_at";
const VISIT_COLUMNS = "id, sex, age_years, age_months, age_days, status, report_id, reports(status)";
const PAGE = 1000; // the API returns at most 1,000 rows a request
const CHUNK = 100; // ids in one request, to keep its address short

/* ---------- Planning ---------- */

/**
 * Which old choice became which new one. Each run of choices taken out is
 * paired with the run put in at the same place, only when both are the same
 * length; a choice that just moved up or down is not a rename.
 */
export function choiceRenames(before: string[], after: string[]): Rename[] {
  // Longest common subsequence, so what stayed in place separates the runs.
  const n = before.length;
  const m = after.length;
  const len = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) len[i][j] = before[i] === after[j] ? len[i + 1][j + 1] + 1 : Math.max(len[i + 1][j], len[i][j + 1]);
  const out: Rename[] = [];
  let gone: string[] = [];
  let come: string[] = [];
  const close = () => {
    if (gone.length === come.length) gone.forEach((from, k) => !after.includes(from) && !before.includes(come[k]) && out.push({ from, to: come[k] }));
    gone = [];
    come = [];
  };
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && before[i] === after[j]) {
      close();
      i++;
      j++;
    } else if (j >= m || (i < n && len[i + 1][j] >= len[i][j + 1])) gone.push(before[i++]);
    else come.push(after[j++]);
  }
  close();
  return out;
}

const hasValue = (r: Pick<LabResult, "value_num" | "value_text">) => r.value_num != null || Boolean(r.value_text?.trim());
const isReleased = (v: VisitBits) => v.status === "published" && Boolean(v.report_id) && (v.reports?.status ?? "ready") === "ready";
const num = (n: number | null | undefined) => (n == null ? null : Number(n));

async function loadResults(column: "parameter_id" | "panel_id" | "lab_visit_tests.test_id", id: string): Promise<ResultRow[]> {
  const out: ResultRow[] = [];
  const columns = `${RESULT_COLUMNS}, lab_visits!inner(${VISIT_COLUMNS})${column === "lab_visit_tests.test_id" ? ", lab_visit_tests!inner(test_id)" : ""}`;
  // Each page starts after the last id read, so rows added meanwhile can't make it skip any.
  for (let after: string | null = null; ; ) {
    let q = db.from("lab_results").select(columns).eq(column, id).neq("lab_visits.status", "cancelled").order("id").limit(PAGE);
    if (after) q = q.gt("id", after);
    const { data, error } = await q;
    if (error) throw new LabError(explain(error, "Couldn't check the existing reports, so nothing was saved."));
    const rows = (data ?? []) as unknown as ResultRow[];
    out.push(...rows);
    if (rows.length < PAGE) return out;
    after = rows[rows.length - 1].id;
  }
}

/** Puts changes that are the same together, so hundreds of results take a few requests. */
function groupPatches(table: Patch["table"], changes: Change[]): Patch[] {
  const by = new Map<string, Patch>();
  for (const { id, set, was } of changes) {
    const key = JSON.stringify([set, was]);
    const p = by.get(key) ?? { table, set, ids: [], ...(was ? { was } : {}) };
    p.ids.push(id);
    by.set(key, p);
  }
  return [...by.values()];
}

/** New positions for rows sorted by rank: the rows swap the positions they already have. */
function reorder(rows: ResultRow[], group: (r: ResultRow) => string, rank: (r: ResultRow) => number) {
  const groups = new Map<string, ResultRow[]>();
  for (const r of rows) groups.set(group(r), [...(groups.get(group(r)) ?? []), r]);
  const changes: Change[] = [];
  for (const list of groups.values()) {
    const places = list.map((r) => r.position).sort((a, b) => a - b);
    [...list]
      .sort((a, b) => rank(a) - rank(b) || a.position - b.position)
      .forEach((r, i) => {
        if (r.position !== places[i]) changes.push({ id: r.id, set: { position: places[i] } });
      });
  }
  return changes;
}

const releasedOrders = (rows: ResultRow[]) => [...new Set(rows.filter((r) => hasValue(r) && isReleased(r.lab_visits)).map((r) => r.visit_id))];

/** What a changed parameter does to saved results: wording, unit, normal range and flag, each for that patient's sex and age. */
export async function planParameter(before: LabParameter, after: Omit<LabParameter, "id" | "lab_reference_ranges">, ranges: RangeRow[], renames: Rename[]): Promise<UpdatePlan> {
  const rows = (await loadResults("parameter_id", before.id)).filter(hasValue);
  const to = new Map(renames.map((r) => [r.from, r.to]));
  const gone = new Set(before.options.filter((o) => after.result_type === "option" && !after.options.includes(o) && !to.has(o)));
  const count = new Map<string, number>();
  const changes: Change[] = [];
  // The database stamps a changed value as entered now, by whoever changed it. This is only new wording for
  // a result entered earlier, and reagent use is counted by that time, so the first stamp is put back.
  // The change itself stays in the result's history.
  const stamps: Change[] = [];
  let reflagged = 0;
  for (const r of rows) {
    const v = r.lab_visits;
    const text = r.value_text != null ? (to.get(r.value_text) ?? r.value_text) : null;
    if (r.value_text != null && (to.has(r.value_text) || gone.has(r.value_text))) count.set(r.value_text, (count.get(r.value_text) ?? 0) + 1);
    const range = pickRange(ranges, v.sex, ageInDays(v.age_years, v.age_months, v.age_days));
    const flag = flagFor(num(r.value_num), text ?? "", range);
    const set: Record<string, unknown> = {};
    if (text !== r.value_text) set.value_text = text;
    if ((r.unit ?? null) !== after.unit) set.unit = after.unit;
    if (num(r.ref_low) !== num(range?.low)) set.ref_low = range?.low ?? null;
    if (num(r.ref_high) !== num(range?.high)) set.ref_high = range?.high ?? null;
    const refText = rangeText(range, after.decimals) || null;
    if ((r.ref_text || null) !== refText) set.ref_text = refText;
    if ((r.flag ?? null) !== flag) {
      set.flag = flag;
      reflagged++;
    }
    if (Object.keys(set).length) changes.push({ id: r.id, set, ...("value_text" in set || "flag" in set ? { was: { value_text: r.value_text, value_num: r.value_num } } : {}) });
    if ("value_text" in set) stamps.push({ id: r.id, set: { entered_by: r.entered_by, entered_at: r.entered_at }, was: { value_text: text } });
  }
  const printed = (["name", "print_name", "unit", "decimals", "result_type", "method", "interpretation"] as const).some((k) => (before[k] ?? null) !== (after[k] ?? null));
  const changed = new Set(changes.map((c) => c.id));
  return {
    patches: [...groupPatches("lab_results", changes), ...groupPatches("lab_results", stamps)],
    visits: releasedOrders(printed ? rows : rows.filter((r) => changed.has(r.id))),
    renamed: renames.map((r) => ({ ...r, count: count.get(r.from) ?? 0 })).filter((r) => r.count),
    kept: [...gone].map((value) => ({ value, count: count.get(value) ?? 0 })).filter((k) => k.count),
    reflagged,
  };
}

/** What a changed panel does: its title, note and subheadings print from the test master; the order of results is saved with each report. */
export async function planPanel(before: LabPanel, after: Pick<LabPanel, "name" | "interpretation" | "new_page">, items: Array<{ parameter_id: string; subheading: string | null }>): Promise<UpdatePlan> {
  const old = [...(before.lab_panel_parameters ?? [])].sort((a, b) => a.position - b.position);
  const key = (l: Array<{ parameter_id: string; subheading: string | null }>) => JSON.stringify(l.map((x) => [x.parameter_id, x.subheading || null]));
  const same = before.name === after.name && (before.interpretation ?? null) === after.interpretation && before.new_page === after.new_page && key(old) === key(items);
  if (same) return NOTHING;
  const rows = await loadResults("panel_id", before.id);
  const place = new Map(items.map((x, i) => [x.parameter_id, i]));
  const changes = reorder(rows, (r) => r.visit_test_id, (r) => place.get(r.parameter_id) ?? items.length);
  return { ...NOTHING, patches: groupPatches("lab_results", changes), visits: releasedOrders(rows) };
}

/** What a changed billable test does: the title on each report, and the order of what it includes. Prices never reach a bill already made. */
export async function planTest(before: LabTest, name: string, comps: Array<{ panel_id: string | null; parameter_id: string | null }>): Promise<UpdatePlan> {
  const old = [...(before.lab_test_components ?? [])].sort((a, b) => a.position - b.position);
  const key = (c: { panel_id: string | null; parameter_id: string | null }) => c.panel_id ?? c.parameter_id ?? "";
  const renamed = before.name !== name;
  const moved = old.map(key).join() !== comps.map(key).join();
  if (!renamed && !moved) return NOTHING;
  const rows = await loadResults("lab_visit_tests.test_id", before.id);
  const place = new Map(comps.map((c, i) => [key(c), i]));
  const changes = moved ? reorder(rows, (r) => r.visit_test_id, (r) => place.get(r.panel_id ?? r.parameter_id) ?? comps.length) : [];
  const changed = new Set(changes.map((c) => c.id));
  return {
    ...NOTHING,
    patches: [...(renamed ? groupPatches("lab_visit_tests", [...new Set(rows.map((r) => r.visit_test_id))].map((id) => ({ id, set: { test_name: name } }))) : []), ...groupPatches("lab_results", changes)],
    visits: releasedOrders(renamed ? rows : rows.filter((r) => changed.has(r.id))),
  };
}

export const NOTHING: UpdatePlan = { patches: [], visits: [], renamed: [], kept: [], reflagged: 0 };

/** Reports made before this still print references for urine, stool and semen. */
const REFERENCES_OFF_SINCE = Date.parse("2026-12-19T03:59:00Z");

/** Orders whose published urine, stool or semen report was made while references were still printed. */
export async function reportsWithReferences(master: Master): Promise<string[]> {
  const panels = new Map(master.panels.map((p) => [p.id, p.name]));
  const codes = new Map(master.parameters.map((p) => [p.id, p.code]));
  const tests = master.tests
    .filter((t) => t.lab_test_components?.some((c) => hidesReference(c.panel_id ? panels.get(c.panel_id) : null, c.parameter_id ? (codes.get(c.parameter_id) ?? "") : "")))
    .map((t) => t.id);
  if (!tests.length) return [];
  const out: string[] = [];
  for (let after: string | null = null; ; ) {
    let q = db.from("lab_visits").select("id, published_at, reports!inner(status, file_path), lab_visit_tests!inner(test_id)").eq("status", "published").eq("reports.status", "ready").in("lab_visit_tests.test_id", tests).order("id").limit(PAGE);
    if (after) q = q.gt("id", after);
    const { data, error } = await q;
    if (error) throw new LabError(explain(error, "Couldn't check the existing reports."));
    const rows = (data ?? []) as unknown as Array<{ id: string; published_at: string | null; reports: { file_path: string | null } }>;
    for (const r of rows) {
      const remade = Number(/\/v(\d+)\//.exec(r.reports.file_path ?? "")?.[1] ?? 0);
      if (Math.max(remade, Date.parse(r.published_at ?? "") || 0) < REFERENCES_OFF_SINCE) out.push(r.id);
    }
    if (rows.length < PAGE) return out;
    after = rows[rows.length - 1].id;
  }
}

/* ---------- The work still to do, kept in this browser ---------- */

/** rev goes up with each change queued, so a report built while another change came in is built again. */
type Job = { patches: Patch[]; visits: string[]; failed: string[]; rev: number };
export type UpdateState = {
  running: boolean;
  /** Reports gone through, of total; updated is how many of them were made again. */
  done: number;
  updated: number;
  total: number;
  failed: number;
  /** Lab numbers with a correction saved but not published: publishing it brings the report up to date. */
  waiting: string[];
  error: string;
};

const KEY = "nova-report-updates";
export const UPDATES_QUEUED = "nova-report-updates-queued";
const EMPTY: Job = { patches: [], visits: [], failed: [], rev: 0 };
// Also held here, in case the browser refuses to store it.
let memory: Job | null = null;

function readJob(): Job {
  try {
    const s = window.localStorage.getItem(KEY);
    if (s) return { ...EMPTY, ...(JSON.parse(s) as Partial<Job>) };
  } catch {
    // Not readable: use what this page knows.
  }
  return memory ?? EMPTY;
}

function writeJob(job: Job) {
  const empty = !job.patches.length && !job.visits.length && !job.failed.length;
  memory = empty ? null : job;
  try {
    if (empty) window.localStorage.removeItem(KEY);
    else window.localStorage.setItem(KEY, JSON.stringify(job));
  } catch (e) {
    console.error("[lab] report updates not stored", e);
  }
}

export const pendingUpdates = () => {
  const j = readJob();
  return { todo: j.patches.length + j.visits.length, failed: j.failed.length };
};

/** Adds planned work; ReportUpdates (on every staff page) picks it up straight away. */
export function queueUpdate(plan: UpdatePlan) {
  if (!plan.patches.length && !plan.visits.length) return;
  const job = readJob();
  writeJob({
    patches: [...job.patches, ...plan.patches],
    visits: [...new Set([...job.visits, ...plan.visits])],
    failed: job.failed.filter((id) => !plan.visits.includes(id)),
    rev: job.rev + 1,
  });
  window.dispatchEvent(new Event(UPDATES_QUEUED));
}

export function retryFailed() {
  const job = readJob();
  writeJob({ ...job, visits: [...new Set([...job.visits, ...job.failed])], failed: [] });
  window.dispatchEvent(new Event(UPDATES_QUEUED));
}

export const forgetFailed = () => writeJob({ ...readJob(), failed: [] });

/* ---------- Doing it ---------- */

function applyPatch({ table, set, ids, was }: Patch) {
  let q = db.from(table).update(set).in("id", ids);
  for (const [column, value] of Object.entries(was ?? {})) q = value == null ? q.is(column, null) : q.eq(column, value);
  return q;
}

type Built = "done" | "skipped" | { waiting: string };

/** Builds one released report again and points its record, and so the patient's link, at the new PDF. The earlier PDF stays in storage. */
async function rebuildReport(visitId: string, signatures: Awaited<ReturnType<typeof import("./reportPdf").loadSignatures>>, centre: (id: string) => Promise<string | null>): Promise<Built> {
  const b = await loadVisit(visitId);
  const v = b.visit;
  if (v.status !== "published" || !v.report_id) return "skipped";
  const { data, error } = await db.from("reports").select("id, report_number, status, file_path").eq("id", v.report_id).maybeSingle();
  if (error) throw new LabError(explain(error, "Couldn't load the report."));
  const report = data as { id: string; report_number: string; status: string; file_path: string } | null;
  if (!report || report.status !== "ready") return "skipped";

  // A correction that is saved but not published must not go out with this.
  if (b.results.some((r) => hasValue(r) && r.status !== "verified")) return { waiting: v.lab_no };
  const blank = b.results.filter((r) => !hasValue(r)).map((r) => r.id);
  if (blank.length && v.published_at) {
    const cleared = await db.from("lab_result_history").select("id").in("result_id", blank).gt("changed_at", v.published_at).limit(1);
    if (cleared.error) throw new LabError(explain(cleared.error, "Couldn't check the report's history."));
    if (cleared.data?.length) return { waiting: v.lab_no };
  }

  const { buildReportPdf } = await import("./reportPdf");
  const bytes = await buildReportPdf({
    visit: v,
    tests: b.tests,
    results: b.results,
    parameters: b.parameters,
    panels: b.panels,
    centreName: v.centre_id ? await centre(v.centre_id) : null,
    verifiedAt: b.results.map((r) => r.verified_at).filter(Boolean).sort().pop() ?? null,
    signatures,
  });
  // The path still ends in the lab number: orders and reports are matched on it.
  const path = `${report.report_number}/v${Date.now()}/${v.lab_no}.pdf`;
  const up = await db.storage.from("reports").upload(path, new Blob([bytes as BlobPart], { type: "application/pdf" }), { contentType: "application/pdf", upsert: false });
  if (up.error) throw new LabError(`The new PDF couldn't be uploaded. (${up.error.message})`);
  const label = b.tests.filter((t) => t.status !== "cancelled").map((t) => t.test_name).join(", ");
  // Only if nobody has published, revoked or deleted it meanwhile.
  const saved = await db
    .from("reports")
    .update({ file_path: path, report_date: v.visit_date, test_name: label.length > 120 ? `${label.slice(0, 117)}...` : label })
    .eq("id", report.id)
    .eq("file_path", report.file_path)
    .eq("status", "ready")
    .select("id");
  if (saved.error || !saved.data?.length) {
    await db.storage.from("reports").remove([path]);
    throw new LabError(saved.error ? explain(saved.error, "Couldn't save the report.") : "The report changed while it was being updated.");
  }
  return "done";
}

async function runJob(report: (s: UpdateState) => void) {
  let done = 0;
  let updated = 0;
  let error = "";
  const waiting: string[] = [];
  const state = (running: boolean): UpdateState => {
    const j = readJob();
    return { running, done, updated, total: done + j.visits.length, failed: j.failed.length, waiting, error };
  };
  if (!pendingUpdates().todo) return;
  report(state(true));
  try {
    const { loadSignatures } = await import("./reportPdf");
    let signatures: Awaited<ReturnType<typeof loadSignatures>> | null = null;
    const centres = new Map<string, Promise<string | null>>();
    const centre = (id: string) => {
      const known = centres.get(id) ?? Promise.resolve(db.from("lab_centres").select("name").eq("id", id).maybeSingle()).then(({ data }) => (data as { name: string } | null)?.name ?? null);
      centres.set(id, known);
      return known;
    };
    for (let job = readJob(); job.patches.length || job.visits.length; job = readJob()) {
      const patch = job.patches[0];
      if (patch) {
        // Results first, in the order the changes were made; the PDFs are built from them.
        // Putting entry times back is one request a result, each a different row, so those go eight at a time.
        const isStamp = (p?: Patch) => Boolean(p && "entered_at" in p.set);
        let n = 1;
        while (isStamp(patch) && n < 8 && isStamp(job.patches[n])) n++;
        const group = job.patches.slice(0, n);
        const sent = await Promise.all(group.map((p) => applyPatch({ ...p, ids: p.ids.slice(0, CHUNK) })));
        const bad = sent.find((r) => r.error);
        if (bad) throw new LabError(explain(bad.error, "Some saved results couldn't be changed."));
        const now = readJob();
        const rest = group.map((p) => ({ ...p, ids: p.ids.slice(CHUNK) })).filter((p) => p.ids.length);
        writeJob({ ...now, patches: [...rest, ...now.patches.slice(n)] });
        continue;
      }
      signatures ??= await loadSignatures();
      const sigs = signatures;
      // Three at a time. They leave the list only once built, so closing the page can't lose one.
      const batch = job.visits.slice(0, 3);
      const built = await Promise.allSettled(batch.map((id) => rebuildReport(id, sigs, centre)));
      const now = readJob();
      if (now.rev !== job.rev) continue;
      const failed: string[] = [];
      built.forEach((r, i) => {
        if (r.status === "rejected") {
          console.error("[lab] report not updated", batch[i], r.reason);
          error = r.reason instanceof Error ? r.reason.message : "";
          failed.push(batch[i]);
          return;
        }
        if (typeof r.value === "object") waiting.push(r.value.waiting);
        if (r.value === "done") updated++;
        done++;
      });
      writeJob({ ...now, visits: now.visits.filter((id) => !batch.includes(id)), failed: [...new Set([...now.failed, ...failed])] });
      report(state(true));
    }
  } catch (e) {
    console.error("[lab] report updates stopped", e);
    error = e instanceof Error ? e.message : "Something went wrong.";
  }
  report(state(false));
}

let active: Promise<void> | null = null;

/** Works through the list, one browser tab at a time. Safe to call again while it runs. */
export function runUpdates(report: (s: UpdateState) => void): Promise<void> {
  active ??= (async () => {
    if (navigator.locks) await navigator.locks.request(KEY, () => runJob(report));
    else await runJob(report);
  })().finally(() => {
    active = null;
  });
  return active;
}
