"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, FlaskConical, LayoutTemplate, Library, Plus, Search, Trash2 } from "lucide-react";
import { Alert, Badge, Button, Card, Checkbox, Drawer, EmptyState, Field, Input, Segmented, Select, Skeleton, Table, TBody, TD, TH, THead, TR, Textarea, useFeedback } from "@/components/ds";
import { loadMaster, saveCentre, savePanel, saveParameter, saveTest, type Master } from "@/lib/lab/api";
import { checkFormula, rupees, type RangeRow } from "@/lib/lab/logic";
import { TEMPLATES, applyTemplate } from "@/lib/lab/templates";
import { STARTER_PANELS, STARTER_PARAMETERS, STARTER_SINGLE_TESTS, applyCatalogueUpdate, loadStarterCatalogue, missingStarterTests, planCatalogueUpdate } from "@/lib/lab/starterCatalogue";
import { choiceRenames, NOTHING, planPanel, planParameter, planTest, queueUpdate, reportsWithReferences, type UpdatePlan } from "@/lib/lab/reportUpdates";
import { useStaff } from "@/components/admin/AdminLayoutShell";
import { ReportSignatures } from "@/components/lab/ReportSignatures";
import { DEPARTMENTS, type LabPanel, type LabParameter, type LabTest, type ResultType } from "@/lib/lab/types";

type Tab = "tests" | "panels" | "parameters" | "lists" | "signatures";

const CODE_RE = /^[A-Z0-9_]{1,24}$/;
const toCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9_]/g, "").slice(0, 24);

export default function LabMasterPage() {
  const [tab, setTab] = useState<Tab>("tests");
  const { canEdit } = useStaff();
  const [master, setMaster] = useState<Master | null>(null);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [editParam, setEditParam] = useState<LabParameter | "new" | null>(null);
  const [editPanel, setEditPanel] = useState<LabPanel | "new" | null>(null);
  const [editTest, setEditTest] = useState<LabTest | "new" | null>(null);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [starterOpen, setStarterOpen] = useState(false);

  // /admin/lab/master/?starter=1 opens the starter catalogue; ?tab=doctors (old link) goes to Referring doctors.
  useEffect(() => {
    const qs = new URLSearchParams(window.location.search);
    if (qs.get("starter") === "1") void Promise.resolve().then(() => setStarterOpen(true));
    const t = qs.get("tab");
    if (t === "doctors") window.location.replace("/admin/lab/doctors/");
    if (t === "panels" || t === "parameters" || t === "lists" || t === "signatures") void Promise.resolve().then(() => setTab(t));
  }, []);

  const load = useCallback(async () => {
    try {
      setMaster(await loadMaster());
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load the test master.");
    }
  }, []);
  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  const s = q.trim().toLowerCase();
  const match = (...vals: Array<string | null | undefined>) => !s || vals.some((v) => v?.toLowerCase().includes(s));

  const paramName = useMemo(() => new Map((master?.parameters ?? []).map((p) => [p.id, p])), [master]);
  const panelName = useMemo(() => new Map((master?.panels ?? []).map((p) => [p.id, p])), [master]);

  const newLabel: Record<Tab, string> = { tests: "New test", panels: "New panel", parameters: "New parameter", lists: "", signatures: "" };
  const openNew = () => {
    if (tab === "tests") setEditTest("new");
    if (tab === "panels") setEditPanel("new");
    if (tab === "parameters") setEditParam("new");
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-fg">Test master</h1>
          <p className="mt-1 text-sm text-fg-subtle">Parameters and normal ranges, panels, billable tests and prices.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" icon={<Library />} onClick={() => setStarterOpen(true)} disabled={!master}>
            Starter catalogue
          </Button>
          <Button size="sm" variant="secondary" icon={<LayoutTemplate />} onClick={() => setTemplatesOpen(true)} disabled={!master}>
            Report templates
          </Button>
          {tab !== "lists" && tab !== "signatures" ? (
            <Button size="sm" icon={<Plus />} onClick={openNew} disabled={!master}>
              {newLabel[tab]}
            </Button>
          ) : null}
        </div>
      </div>

      {error ? <Alert tone="danger">{error}</Alert> : null}
      {master ? <OldReferences master={master} /> : null}

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="overflow-x-auto">
          <Segmented<Tab>
            label="Master section"
            value={tab}
            onChange={setTab}
            options={[
              { value: "tests", label: "Billable tests", count: master?.tests.length },
              { value: "panels", label: "Panels", count: master?.panels.length },
              { value: "parameters", label: "Parameters", count: master?.parameters.length },
              { value: "lists", label: "Collection centres" },
              ...(canEdit ? [{ value: "signatures" as const, label: "Report signatures" }] : []),
            ]}
          />
        </div>
        {tab !== "lists" && tab !== "signatures" ? (
          <div className="relative lg:ml-auto lg:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" aria-hidden="true" />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              aria-label="Search"
              placeholder="Search code or name"
              className="h-10 w-full rounded-md border border-line-input bg-surface pl-9 pr-3 text-sm text-fg shadow-xs outline-none placeholder:text-fg-subtle focus:border-focus focus:shadow-focus"
            />
          </div>
        ) : null}
      </div>

      {!master ? (
        error ? null : <Skeleton className="h-80 w-full" />
      ) : tab === "lists" ? (
        <ListsAndCentres master={master} onChanged={load} />
      ) : tab === "signatures" && canEdit ? (
        <ReportSignatures />
      ) : (
        <Card padded={false} className="overflow-hidden">
          {tab === "tests" ? (
            master.tests.length === 0 ? (
              <Empty what="billable tests" hint="A billable test is what the patient pays for. It can include panels (like CBC) and single parameters." onNew={openNew} />
            ) : (
              <Table>
                <THead>
                  <tr>
                    <TH>Code</TH>
                    <TH>Test</TH>
                    <TH>Includes</TH>
                    <TH>Sample</TH>
                    <TH className="text-right">Price</TH>
                  </tr>
                </THead>
                <TBody>
                  {master.tests
                    .filter((t) => match(t.code, t.name, t.category))
                    .map((t) => (
                      <TR key={t.id} interactive onClick={() => setEditTest(t)}>
                        <TD className="font-mono text-sm">{t.code}</TD>
                        <TD>
                          <span className="font-medium">{t.name}</span>
                          {!t.is_active ? <Badge className="ml-2">Inactive</Badge> : null}
                          {t.category ? <span className="block text-xs text-fg-subtle">{t.category}</span> : null}
                        </TD>
                        <TD className="max-w-xs text-sm text-fg-muted">
                          <span className="line-clamp-2">
                            {(t.lab_test_components ?? [])
                              .sort((a, b) => a.position - b.position)
                              .map((c) => (c.panel_id ? panelName.get(c.panel_id)?.name : c.parameter_id ? paramName.get(c.parameter_id)?.name : ""))
                              .filter(Boolean)
                              .join(", ") || <span className="text-danger">Nothing yet</span>}
                          </span>
                        </TD>
                        <TD className="text-sm text-fg-muted">{[t.sample_type, t.container].filter(Boolean).join(" · ")}</TD>
                        <TD className="text-right tabular">{rupees(Number(t.price_inr))}</TD>
                      </TR>
                    ))}
                </TBody>
              </Table>
            )
          ) : tab === "panels" ? (
            master.panels.length === 0 ? (
              <Empty what="panels" hint="A panel is a group printed together, like Complete blood count or Lipid profile." onNew={openNew} />
            ) : (
              <Table>
                <THead>
                  <tr>
                    <TH>Code</TH>
                    <TH>Panel</TH>
                    <TH>Department</TH>
                    <TH>Parameters</TH>
                  </tr>
                </THead>
                <TBody>
                  {master.panels
                    .filter((p) => match(p.code, p.name, p.department))
                    .map((p) => (
                      <TR key={p.id} interactive onClick={() => setEditPanel(p)}>
                        <TD className="font-mono text-sm">{p.code}</TD>
                        <TD className="font-medium">
                          {p.name}
                          {!p.is_active ? <Badge className="ml-2">Inactive</Badge> : null}
                        </TD>
                        <TD className="text-sm text-fg-muted">{p.department}</TD>
                        <TD className="max-w-sm text-sm text-fg-muted">
                          <span className="line-clamp-2">
                            {(p.lab_panel_parameters ?? [])
                              .sort((a, b) => a.position - b.position)
                              .map((pp) => paramName.get(pp.parameter_id)?.name)
                              .filter(Boolean)
                              .join(", ")}
                          </span>
                        </TD>
                      </TR>
                    ))}
                </TBody>
              </Table>
            )
          ) : tab === "parameters" ? (
            master.parameters.length === 0 ? (
              <Empty what="parameters" hint="A parameter is one reported value, like Haemoglobin, with its unit and normal ranges." onNew={openNew} />
            ) : (
              <Table>
                <THead>
                  <tr>
                    <TH>Code</TH>
                    <TH>Parameter</TH>
                    <TH>Department</TH>
                    <TH>Type</TH>
                    <TH>Unit</TH>
                    <TH>Ranges</TH>
                  </tr>
                </THead>
                <TBody>
                  {master.parameters
                    .filter((p) => match(p.code, p.name, p.department, p.print_name))
                    .map((p) => (
                      <TR key={p.id} interactive onClick={() => setEditParam(p)}>
                        <TD className="font-mono text-sm">{p.code}</TD>
                        <TD className="font-medium">
                          {p.name}
                          {!p.is_active ? <Badge className="ml-2">Inactive</Badge> : null}
                        </TD>
                        <TD className="text-sm text-fg-muted">{p.department}</TD>
                        <TD className="text-sm text-fg-muted">{p.result_type}</TD>
                        <TD className="text-sm text-fg-muted">{p.unit}</TD>
                        <TD className="text-sm">
                          {(p.lab_reference_ranges ?? []).length ? (
                            (p.lab_reference_ranges ?? []).length
                          ) : p.result_type === "memo" || p.result_type === "text" ? (
                            <span className="text-fg-subtle">-</span>
                          ) : (
                            <span className="text-warning">None</span>
                          )}
                        </TD>
                      </TR>
                    ))}
                </TBody>
              </Table>
            )
          ) : null}
        </Card>
      )}

      {master && editParam ? <ParameterDrawer master={master} value={editParam} onClose={() => setEditParam(null)} onSaved={load} /> : null}
      {master && editPanel ? <PanelDrawer master={master} value={editPanel} onClose={() => setEditPanel(null)} onSaved={load} /> : null}
      {master && editTest ? <TestDrawer master={master} value={editTest} onClose={() => setEditTest(null)} onSaved={load} /> : null}
      {master && templatesOpen ? <TemplatesDrawer master={master} onClose={() => setTemplatesOpen(false)} onSaved={load} /> : null}
      {master && starterOpen ? <StarterDrawer master={master} onClose={() => setStarterOpen(false)} onSaved={load} /> : null}
    </div>
  );
}

function Empty({ what, hint, onNew }: { what: string; hint: string; onNew: () => void }) {
  return (
    <EmptyState
      icon={<FlaskConical />}
      title={`No ${what} yet`}
      description={hint}
      action={
        <Button icon={<Plus />} onClick={onNew}>
          Add the first one
        </Button>
      }
    />
  );
}

function DrawerFooter({ onClose, onSave, busy, label = "Save" }: { onClose: () => void; onSave: () => void; busy: boolean; label?: string }) {
  return (
    <div className="flex justify-end gap-2">
      <Button variant="ghost" onClick={onClose}>
        Cancel
      </Button>
      <Button loading={busy} onClick={onSave}>
        {label}
      </Button>
    </div>
  );
}

/* ---------- Parameter ---------- */

type AgeUnit = "days" | "months" | "years";
type RangeDraft = {
  sex: "any" | "male" | "female";
  from: string;
  fromUnit: AgeUnit;
  to: string;
  toUnit: AgeUnit;
  low: string;
  high: string;
  critical_low: string;
  critical_high: string;
  display_text: string;
  normal_values: string;
};
const DAYS: Record<AgeUnit, number> = { days: 1, months: 30.4375, years: 365.25 };
const MAX_DAYS = 54750;

/** Picklist choices: one per line; typed all on one line, commas separate them. */
function splitChoices(text: string): string[] {
  const lines = text.includes("\n") ? text.split("\n") : text.split(",");
  return lines.map((x) => x.trim()).filter(Boolean);
}

function splitDays(d: number): { n: string; unit: AgeUnit } {
  if (d === 0) return { n: "0", unit: "years" };
  if (d >= MAX_DAYS) return { n: "", unit: "years" };
  for (const unit of ["years", "months"] as const) {
    const n = d / DAYS[unit];
    if (Math.abs(n - Math.round(n)) < 0.02) return { n: String(Math.round(n)), unit };
  }
  return { n: String(d), unit: "days" };
}

/** "Male, 18 years and older: 5000 – 10000", so staff can read a range at a glance. */
function rangeSummary(r: RangeDraft, numeric: boolean): string {
  const sex = r.sex === "any" ? "Any sex" : r.sex === "male" ? "Male" : "Female";
  const unit = (n: string, u: AgeUnit) => `${n} ${n === "1" ? u.replace(/s$/, "") : u}`;
  const from = Number(r.from) || 0;
  const to = r.to.trim();
  const age = !to ? (from ? `${unit(r.from, r.fromUnit)} and older` : "all ages") : from ? `${unit(r.from, r.fromUnit)} to under ${unit(to, r.toUnit)}` : `under ${unit(to, r.toUnit)}`;
  const value = r.display_text.trim()
    ? r.display_text.trim()
    : numeric
      ? r.low.trim() && r.high.trim()
        ? `${r.low.trim()} – ${r.high.trim()}`
        : r.low.trim()
          ? `${r.low.trim()} and above`
          : r.high.trim()
            ? `up to ${r.high.trim()}`
            : "no numbers yet"
      : r.normal_values.trim() || "no normal values yet";
  return `${sex}, ${age}: ${value}`;
}

const numOrNull = (s: string) => (s.trim() === "" || Number.isNaN(Number(s)) ? null : Number(s));

/** Offers to make older urine, stool and semen reports again without references. Gone once there are none left. */
function OldReferences({ master }: { master: Master }) {
  const [visits, setVisits] = useState<string[]>([]);
  useEffect(() => {
    let gone = false;
    reportsWithReferences(master).then(
      (v) => !gone && setVisits(v),
      (e) => console.error("[lab]", e),
    );
    return () => {
      gone = true;
    };
  }, [master]);
  if (!visits.length) return null;
  return (
    <Alert
      tone="info"
      title={`${visits.length} published urine, stool or semen report${visits.length === 1 ? " still shows" : "s still show"} references`}
      action={
        <Button
          size="sm"
          onClick={() => {
            queueUpdate({ ...NOTHING, visits });
            setVisits([]);
          }}
        >
          Remove them from {visits.length === 1 ? "this report" : "these reports"}
        </Button>
      }
    >
      New reports leave them out. Patients&apos; links stay the same.
    </Alert>
  );
}

/** Tells staff what a change does to reports already made, and asks. No question when it reaches none. */
function useConfirmReports() {
  const { confirm } = useFeedback();
  return async (plan: UpdatePlan, extra: string[] = []) => {
    const saved = new Set(plan.patches.flatMap((p) => p.ids)).size;
    if (!saved && !plan.visits.length) return true;
    const n = (k: number, one: string) => `${k} ${one}${k === 1 ? "" : "s"}`;
    const lines = [
      ...plan.renamed.map((r) => `“${r.from}” becomes “${r.to}” on ${n(r.count, "saved result")}.`),
      ...plan.kept.map((k) => `${n(k.count, "saved result")} with “${k.value}” will keep it, because it isn't clear which choice replaces it.`),
      ...extra,
      plan.reflagged ? `${n(plan.reflagged, "result")} will change between normal and high, low or abnormal.` : "",
      plan.visits.length ? `${n(plan.visits.length, "published report")} will be made again. Patients who open their link, even one sent earlier, see the new version.` : "No published report changes, only orders still being worked on.",
    ].filter(Boolean);
    return confirm({
      title: "Change existing reports too?",
      description: (
        <ul className="list-disc space-y-1 pl-5">
          {lines.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      ),
      confirmLabel: "Save and update reports",
    });
  };
}

function ParameterDrawer({ master, value, onClose, onSaved }: { master: Master; value: LabParameter | "new"; onClose: () => void; onSaved: () => Promise<void> }) {
  const { toast } = useFeedback();
  const confirmReports = useConfirmReports();
  const init = value === "new" ? null : value;
  const [f, setF] = useState({
    code: init?.code ?? "",
    name: init?.name ?? "",
    print_name: init?.print_name ?? "",
    department: init?.department ?? "Haematology",
    result_type: (init?.result_type ?? "numeric") as ResultType,
    unit: init?.unit ?? "",
    decimals: String(init?.decimals ?? 1),
    options: (init?.options ?? []).join("\n"),
    default_value: init?.default_value ?? "",
    formula: init?.formula ?? "",
    method: init?.method ?? "",
    specimen: init?.specimen ?? "",
    interpretation: init?.interpretation ?? "",
    is_active: init?.is_active ?? true,
    sort_order: String(init?.sort_order ?? 100),
  });
  const [ranges, setRanges] = useState<RangeDraft[]>(
    (init?.lab_reference_ranges ?? []).map((r) => {
      const a = splitDays(r.age_min_days);
      const b = splitDays(r.age_max_days);
      return {
        sex: r.sex,
        from: a.n,
        fromUnit: a.unit,
        to: b.n,
        toUnit: b.unit,
        low: r.low?.toString() ?? "",
        high: r.high?.toString() ?? "",
        critical_low: r.critical_low?.toString() ?? "",
        critical_high: r.critical_high?.toString() ?? "",
        display_text: r.display_text ?? "",
        normal_values: (r.normal_values ?? []).join(", "),
      };
    }),
  );
  const [alsoTest, setAlsoTest] = useState(false);
  const [testPrice, setTestPrice] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (k: keyof typeof f, v: string | boolean) => setF((x) => ({ ...x, [k]: v }));
  const blankRange = (): RangeDraft => ({ sex: "any", from: "0", fromUnit: "years", to: "", toUnit: "years", low: "", high: "", critical_low: "", critical_high: "", display_text: "", normal_values: "" });

  const save = async () => {
    setErr("");
    const code = toCode(f.code);
    if (!CODE_RE.test(code)) return setErr("Code: capital letters, numbers or _ only, up to 24.");
    if (!f.name.trim()) return setErr("Enter the name.");
    if (f.result_type === "option" && !f.options.trim()) return setErr("List the choices for this picklist.");
    if (f.result_type === "calculated" || (f.result_type === "numeric" && f.formula.trim())) {
      try {
        const refs = checkFormula(f.formula);
        const known = new Set(master.parameters.map((p) => p.code));
        const missing = refs.filter((r) => !known.has(r));
        if (missing.length) return setErr(`Formula uses unknown codes: ${missing.join(", ")}.`);
      } catch (e) {
        return setErr(`Formula: ${e instanceof Error ? e.message : "not valid"}. Use codes in braces, e.g. {TCHOL} - {HDL}.`);
      }
    }
    const options = splitChoices(f.options);
    // "Absent" changed to "Nil" in the choices: results, normal values and the default that say Absent follow.
    const renames = init && init.result_type === "option" && f.result_type === "option" ? choiceRenames(init.options, options) : [];
    const follow = (s: string) => renames.find((r) => r.from === s)?.to ?? s;
    const rows: RangeRow[] = [];
    for (const [i, r] of ranges.entries()) {
      const min = Math.round((Number(r.from) || 0) * DAYS[r.fromUnit]);
      const max = r.to.trim() ? Math.round(Number(r.to) * DAYS[r.toUnit]) : MAX_DAYS;
      if (max <= min) return setErr(`Range ${i + 1}: the "to" age must be above the "from" age.`);
      const low = numOrNull(r.low);
      const high = numOrNull(r.high);
      if (low != null && high != null && low > high) return setErr(`Range ${i + 1}: low is above high.`);
      rows.push({
        sex: r.sex,
        age_min_days: min,
        age_max_days: max,
        low,
        high,
        critical_low: numOrNull(r.critical_low),
        critical_high: numOrNull(r.critical_high),
        display_text: r.display_text.trim() || null,
        normal_values: [...new Set(r.normal_values.split(",").map((x) => follow(x.trim())).filter(Boolean))],
      });
    }
    const next = {
      code,
      name: f.name.trim(),
      print_name: f.print_name.trim() || null,
      department: f.department.trim() || "General",
      result_type: f.result_type,
      unit: f.unit.trim() || null,
      decimals: Math.max(0, Math.min(4, Number(f.decimals) || 0)),
      options,
      default_value: follow(f.default_value.trim()) || null,
      formula: f.result_type === "calculated" || f.result_type === "numeric" ? f.formula.trim() || null : null,
      method: f.method.trim() || null,
      specimen: f.specimen.trim() || null,
      interpretation: f.interpretation.trim() || null,
      is_active: f.is_active,
      sort_order: Number(f.sort_order) || 100,
    };
    setBusy(true);
    try {
      const plan = init ? await planParameter(init, next, rows, renames) : NOTHING;
      if (!(await confirmReports(plan, init && (init.formula ?? null) !== next.formula ? ["The new formula is used for results entered from now on. Values already reported stay as they are."] : []))) return;
      const id = await saveParameter({ ...(init ? { id: init.id } : {}), ...next }, rows);
      queueUpdate(plan);
      if (alsoTest && !init) {
        await saveTest({ code, name: f.name.trim(), price_inr: Number(testPrice) || 0, sample_type: f.specimen.trim() || null }, [{ panel_id: null, parameter_id: id }], []);
      }
      await onSaved();
      toast({ tone: "success", title: "Parameter saved", description: f.name.trim() });
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't save.");
    } finally {
      setBusy(false);
    }
  };

  const hasRanges = f.result_type !== "memo";
  return (
    <Drawer open onClose={onClose} width="lg" title={init ? init.name : "New parameter"} subtitle={init?.code} footer={<DrawerFooter onClose={onClose} onSave={() => void save()} busy={busy} />}>
      <div className="flex flex-col gap-4">
        {err ? <Alert tone="danger">{err}</Alert> : null}
        <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
          <Field id="pm-code" label="Code" hint="e.g. HB">
            <Input id="pm-code" value={f.code} onChange={(e) => set("code", toCode(e.target.value))} className="font-mono" />
          </Field>
          <Field id="pm-name" label="Name">
            <Input id="pm-name" value={f.name} onChange={(e) => set("name", e.target.value)} />
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="pm-print" label="Name on report" optional>
            <Input id="pm-print" value={f.print_name} onChange={(e) => set("print_name", e.target.value)} />
          </Field>
          <Field id="pm-dept" label="Department">
            <Input id="pm-dept" list="pm-depts" value={f.department} onChange={(e) => set("department", e.target.value)} />
            <datalist id="pm-depts">
              {DEPARTMENTS.map((d) => (
                <option key={d} value={d} />
              ))}
            </datalist>
          </Field>
          <Field id="pm-type" label="Result type">
            <Select id="pm-type" value={f.result_type} onChange={(e) => set("result_type", e.target.value)}>
              <option value="numeric">Number</option>
              <option value="option">Picklist</option>
              <option value="text">Short text</option>
              <option value="memo">Long text (findings, impression)</option>
              <option value="calculated">Calculated from other values</option>
            </Select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field id="pm-unit" label="Unit" optional>
              <Input id="pm-unit" value={f.unit} onChange={(e) => set("unit", e.target.value)} placeholder="g/dL" />
            </Field>
            <Field id="pm-dec" label="Decimals">
              <Input id="pm-dec" inputMode="numeric" value={f.decimals} onChange={(e) => set("decimals", e.target.value.replace(/\D/g, ""))} />
            </Field>
          </div>
        </div>
        {f.result_type === "option" ? (
          <Field id="pm-options" label="Choices" hint="One per line, so a choice can have a comma in it (e.g. Micro,hypo(+)). Typed on one line, commas separate them.">
            <Textarea id="pm-options" rows={Math.min(8, Math.max(3, f.options.split("\n").length + 1))} value={f.options} onChange={(e) => set("options", e.target.value)} />
          </Field>
        ) : null}
        {f.result_type === "calculated" || f.result_type === "numeric" ? (
          <Field
            id="pm-formula"
            label={f.result_type === "calculated" ? "Formula" : "Auto-fill formula"}
            optional={f.result_type === "numeric"}
            hint={
              f.result_type === "calculated"
                ? "Codes in braces with + - * / ^ and brackets, e.g. {TCHOL} - {HDL} - {TG} / 5. Also if(), min(), max(), {AGE} in years and {FEMALE} or {MALE} as 1 or 0."
                : "Fills the value from other results, and staff can still type the analyser's value over it, e.g. {PCV} / {RBC} * 10 for MCV."
            }
          >
            <Input id="pm-formula" value={f.formula} onChange={(e) => set("formula", e.target.value)} className="font-mono" />
          </Field>
        ) : null}
        <div className="grid gap-4 sm:grid-cols-3">
          <Field id="pm-default" label="Default value" optional>
            <Input id="pm-default" value={f.default_value} onChange={(e) => set("default_value", e.target.value)} />
          </Field>
          <Field id="pm-method" label="Method" optional>
            <Input id="pm-method" value={f.method} onChange={(e) => set("method", e.target.value)} />
          </Field>
          <Field id="pm-spec" label="Specimen" optional>
            <Input id="pm-spec" value={f.specimen} onChange={(e) => set("specimen", e.target.value)} placeholder="EDTA blood" />
          </Field>
        </div>
        <Field id="pm-interp" label="Interpretation printed under the result" optional>
          <Textarea id="pm-interp" rows={2} value={f.interpretation} onChange={(e) => set("interpretation", e.target.value)} />
        </Field>

        {hasRanges ? (
          <div className="rounded-lg border border-line">
            <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-3">
              <div>
                <p className="text-sm font-semibold text-fg">Normal ranges</p>
                <p className="mt-0.5 text-xs text-fg-subtle">Printed on the report and used to mark results high or low. Add one per sex or age group; each patient gets the closest match. Reports already made change too when you save.</p>
              </div>
              <Button size="sm" variant="secondary" icon={<Plus />} onClick={() => setRanges((r) => [...r, blankRange()])}>
                Add range
              </Button>
            </div>
            {ranges.length === 0 ? (
              <p className="px-4 py-3 text-sm text-fg-subtle">No ranges yet. Add one, e.g. any sex, all ages.</p>
            ) : (
              <div className="flex flex-col divide-y divide-line">
                {ranges.map((r, i) => {
                  const up = (k: keyof RangeDraft, v: string) => setRanges((list) => list.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
                  const numeric = f.result_type === "numeric" || f.result_type === "calculated";
                  const id = `rg-${i}`;
                  return (
                    <div key={i} className="flex flex-col gap-3 px-4 py-4">
                      <div className="flex items-center justify-between gap-3">
                        <p className="text-sm font-medium text-fg">
                          <span className="text-fg-subtle">Range {i + 1}:</span> {rangeSummary(r, numeric)}
                        </p>
                        <button
                          type="button"
                          aria-label={`Remove range ${i + 1}`}
                          onClick={() => setRanges((list) => list.filter((_, j) => j !== i))}
                          className="grid size-9 shrink-0 place-items-center rounded-md text-fg-subtle hover:bg-surface-muted hover:text-danger"
                        >
                          <Trash2 className="size-4" />
                        </button>
                      </div>
                      <div className="grid gap-3 sm:grid-cols-[8rem_minmax(0,1fr)_minmax(0,1fr)]">
                        <Field id={`${id}-sex`} label="Sex">
                          <Select id={`${id}-sex`} value={r.sex} onChange={(e) => up("sex", e.target.value)}>
                            <option value="any">Any</option>
                            <option value="male">Male</option>
                            <option value="female">Female</option>
                          </Select>
                        </Field>
                        <Field id={`${id}-from`} label="Age from">
                          <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-2">
                            <Input id={`${id}-from`} inputMode="decimal" value={r.from} onChange={(e) => up("from", e.target.value.replace(/[^\d.]/g, ""))} />
                            <Select aria-label="Age from unit" value={r.fromUnit} onChange={(e) => up("fromUnit", e.target.value)}>
                              <option value="days">days</option>
                              <option value="months">months</option>
                              <option value="years">years</option>
                            </Select>
                          </div>
                        </Field>
                        <Field id={`${id}-to`} label="Age up to">
                          <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-2">
                            <Input id={`${id}-to`} inputMode="decimal" placeholder="Any" value={r.to} onChange={(e) => up("to", e.target.value.replace(/[^\d.]/g, ""))} />
                            <Select aria-label="Age up to unit" value={r.toUnit} onChange={(e) => up("toUnit", e.target.value)}>
                              <option value="days">days</option>
                              <option value="months">months</option>
                              <option value="years">years</option>
                            </Select>
                          </div>
                        </Field>
                      </div>
                      {numeric ? (
                        <div className="grid gap-3 sm:grid-cols-2">
                          <Field id={`${id}-low`} label="Normal from">
                            <Input id={`${id}-low`} inputMode="decimal" value={r.low} onChange={(e) => up("low", e.target.value)} />
                          </Field>
                          <Field id={`${id}-high`} label="Normal to">
                            <Input id={`${id}-high`} inputMode="decimal" value={r.high} onChange={(e) => up("high", e.target.value)} />
                          </Field>
                          <Field id={`${id}-clow`} label="Critical below" optional>
                            <Input id={`${id}-clow`} inputMode="decimal" value={r.critical_low} onChange={(e) => up("critical_low", e.target.value)} />
                          </Field>
                          <Field id={`${id}-chigh`} label="Critical above" optional>
                            <Input id={`${id}-chigh`} inputMode="decimal" value={r.critical_high} onChange={(e) => up("critical_high", e.target.value)} />
                          </Field>
                        </div>
                      ) : (
                        <Field id={`${id}-normal`} label="Normal values" hint="Separate with commas, e.g. Negative, Absent">
                          <Input id={`${id}-normal`} value={r.normal_values} onChange={(e) => up("normal_values", e.target.value)} />
                        </Field>
                      )}
                      <Field id={`${id}-text`} label="Print this instead of the range" optional>
                        <Input id={`${id}-text`} placeholder="e.g. Desirable: below 200" value={r.display_text} onChange={(e) => up("display_text", e.target.value)} />
                      </Field>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-6">
          <Checkbox id="pm-active" checked={f.is_active} onChange={(e) => set("is_active", e.target.checked)} label="Active" />
          <div className="w-28">
            <Field id="pm-sort" label="Sort order">
              <Input id="pm-sort" inputMode="numeric" value={f.sort_order} onChange={(e) => set("sort_order", e.target.value.replace(/\D/g, ""))} />
            </Field>
          </div>
        </div>
        {!init ? (
          <div className="rounded-lg border border-line bg-canvas p-4">
            <Checkbox id="pm-also" checked={alsoTest} onChange={(e) => setAlsoTest(e.target.checked)} label="Also create a billable test for this parameter alone" description="Handy for single tests like TSH or Vitamin D." />
            {alsoTest ? (
              <Field id="pm-price" label="Price (₹)" className="mt-3 w-40">
                <Input id="pm-price" inputMode="decimal" value={testPrice} onChange={(e) => setTestPrice(e.target.value.replace(/[^\d.]/g, ""))} />
              </Field>
            ) : null}
          </div>
        ) : null}
      </div>
    </Drawer>
  );
}

/* ---------- Panel ---------- */

function PanelDrawer({ master, value, onClose, onSaved }: { master: Master; value: LabPanel | "new"; onClose: () => void; onSaved: () => Promise<void> }) {
  const { toast } = useFeedback();
  const confirmReports = useConfirmReports();
  const init = value === "new" ? null : value;
  const [f, setF] = useState({
    code: init?.code ?? "",
    name: init?.name ?? "",
    department: init?.department ?? "Haematology",
    interpretation: init?.interpretation ?? "",
    new_page: init?.new_page ?? false,
    is_active: init?.is_active ?? true,
  });
  const [items, setItems] = useState<Array<{ parameter_id: string; subheading: string }>>(
    (init?.lab_panel_parameters ?? []).sort((a, b) => a.position - b.position).map((x) => ({ parameter_id: x.parameter_id, subheading: x.subheading ?? "" })),
  );
  const [pick, setPick] = useState("");
  const [alsoTest, setAlsoTest] = useState(false);
  const [testPrice, setTestPrice] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (k: keyof typeof f, v: string | boolean) => setF((x) => ({ ...x, [k]: v }));
  const byLabel = new Map(master.parameters.map((p) => [`${p.code} · ${p.name}`, p]));

  const addPicked = () => {
    const p = byLabel.get(pick);
    if (!p) return;
    if (!items.some((x) => x.parameter_id === p.id)) setItems((l) => [...l, { parameter_id: p.id, subheading: "" }]);
    setPick("");
  };
  const move = (i: number, d: -1 | 1) =>
    setItems((l) => {
      const n = [...l];
      const j = i + d;
      if (j < 0 || j >= n.length) return l;
      [n[i], n[j]] = [n[j], n[i]];
      return n;
    });

  const save = async () => {
    setErr("");
    const code = toCode(f.code);
    if (!CODE_RE.test(code)) return setErr("Code: capital letters, numbers or _ only.");
    if (!f.name.trim()) return setErr("Enter the name.");
    if (!items.length) return setErr("Add at least one parameter.");
    setBusy(true);
    try {
      const next = { code, name: f.name.trim(), department: f.department.trim() || "General", interpretation: f.interpretation.trim() || null, new_page: f.new_page, is_active: f.is_active };
      const params = items.map((x) => ({ parameter_id: x.parameter_id, subheading: x.subheading.trim() || null }));
      const plan = init ? await planPanel(init, next, params) : NOTHING;
      if (!(await confirmReports(plan))) return;
      const id = await savePanel({ ...(init ? { id: init.id } : {}), ...next }, params);
      queueUpdate(plan);
      if (alsoTest && !init) await saveTest({ code, name: f.name.trim(), price_inr: Number(testPrice) || 0 }, [{ panel_id: id, parameter_id: null }], []);
      await onSaved();
      toast({ tone: "success", title: "Panel saved", description: f.name.trim() });
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't save.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Drawer open onClose={onClose} width="lg" title={init ? init.name : "New panel"} subtitle={init?.code} footer={<DrawerFooter onClose={onClose} onSave={() => void save()} busy={busy} />}>
      <div className="flex flex-col gap-4">
        {err ? <Alert tone="danger">{err}</Alert> : null}
        <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
          <Field id="pn-code" label="Code" hint="e.g. CBC">
            <Input id="pn-code" value={f.code} onChange={(e) => set("code", toCode(e.target.value))} className="font-mono" />
          </Field>
          <Field id="pn-name" label="Name">
            <Input id="pn-name" value={f.name} onChange={(e) => set("name", e.target.value)} />
          </Field>
        </div>
        <Field id="pn-dept" label="Department">
          <Input id="pn-dept" list="pn-depts" value={f.department} onChange={(e) => set("department", e.target.value)} />
          <datalist id="pn-depts">
            {DEPARTMENTS.map((d) => (
              <option key={d} value={d} />
            ))}
          </datalist>
        </Field>

        <div className="rounded-lg border border-line">
          <div className="flex flex-col gap-2 border-b border-line px-4 py-3 sm:flex-row">
            <Input
              list="pn-params"
              aria-label="Add a parameter"
              placeholder="Type to find a parameter"
              value={pick}
              onChange={(e) => setPick(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addPicked();
                }
              }}
              className="h-9 min-h-9 py-1 text-sm"
            />
            <datalist id="pn-params">
              {master.parameters.filter((p) => p.is_active && !items.some((x) => x.parameter_id === p.id)).map((p) => (
                <option key={p.id} value={`${p.code} · ${p.name}`} />
              ))}
            </datalist>
            <Button size="sm" variant="secondary" icon={<Plus />} onClick={addPicked} disabled={!byLabel.has(pick)}>
              Add
            </Button>
          </div>
          {items.length === 0 ? (
            <p className="px-4 py-3 text-sm text-fg-subtle">No parameters yet. Create them on the Parameters tab first.</p>
          ) : (
            <ol className="divide-y divide-line">
              {items.map((it, i) => {
                const p = master.parameters.find((x) => x.id === it.parameter_id);
                return (
                  <li key={it.parameter_id} className="grid items-center gap-2 px-4 py-2 sm:grid-cols-[1fr_12rem_auto]">
                    <span className="text-sm">
                      <span className="font-mono text-xs text-fg-subtle">{p?.code}</span> <span className="font-medium">{p?.name}</span>
                    </span>
                    <Input aria-label="Subheading above this row" placeholder="Subheading (optional)" className="h-8 min-h-8 py-1 text-xs" value={it.subheading} onChange={(e) => setItems((l) => l.map((x, j) => (j === i ? { ...x, subheading: e.target.value } : x)))} />
                    <span className="flex gap-1">
                      <button type="button" aria-label="Move up" onClick={() => move(i, -1)} className="grid size-8 place-items-center rounded-md text-fg-subtle hover:bg-surface-muted">
                        <ArrowUp className="size-4" />
                      </button>
                      <button type="button" aria-label="Move down" onClick={() => move(i, 1)} className="grid size-8 place-items-center rounded-md text-fg-subtle hover:bg-surface-muted">
                        <ArrowDown className="size-4" />
                      </button>
                      <button type="button" aria-label="Remove" onClick={() => setItems((l) => l.filter((_, j) => j !== i))} className="grid size-8 place-items-center rounded-md text-fg-subtle hover:bg-surface-muted hover:text-danger">
                        <Trash2 className="size-4" />
                      </button>
                    </span>
                  </li>
                );
              })}
            </ol>
          )}
        </div>

        <Field id="pn-interp" label="Interpretation printed under the panel" optional>
          <Textarea id="pn-interp" rows={2} value={f.interpretation} onChange={(e) => set("interpretation", e.target.value)} />
        </Field>
        <div className="flex flex-wrap gap-6">
          <Checkbox id="pn-page" checked={f.new_page} onChange={(e) => set("new_page", e.target.checked)} label="Start on a new page" />
          <Checkbox id="pn-active" checked={f.is_active} onChange={(e) => set("is_active", e.target.checked)} label="Active" />
        </div>
        {!init ? (
          <div className="rounded-lg border border-line bg-canvas p-4">
            <Checkbox id="pn-also" checked={alsoTest} onChange={(e) => setAlsoTest(e.target.checked)} label="Also create a billable test for this panel" />
            {alsoTest ? (
              <Field id="pn-price" label="Price (₹)" className="mt-3 w-40">
                <Input id="pn-price" inputMode="decimal" value={testPrice} onChange={(e) => setTestPrice(e.target.value.replace(/[^\d.]/g, ""))} />
              </Field>
            ) : null}
          </div>
        ) : null}
      </div>
    </Drawer>
  );
}

/* ---------- Billable test ---------- */

function TestDrawer({ master, value, onClose, onSaved }: { master: Master; value: LabTest | "new"; onClose: () => void; onSaved: () => Promise<void> }) {
  const { toast } = useFeedback();
  const confirmReports = useConfirmReports();
  const init = value === "new" ? null : value;
  const [f, setF] = useState({
    code: init?.code ?? "",
    name: init?.name ?? "",
    category: init?.category ?? "",
    sample_type: init?.sample_type ?? "",
    container: init?.container ?? "",
    tat_hours: init?.tat_hours?.toString() ?? "",
    price_inr: init ? String(Number(init.price_inr)) : "",
    referral_pct: init?.referral_pct?.toString() ?? "",
    is_active: init?.is_active ?? true,
  });
  const [comps, setComps] = useState<Array<{ panel_id: string | null; parameter_id: string | null }>>(
    (init?.lab_test_components ?? []).sort((a, b) => a.position - b.position).map((c) => ({ panel_id: c.panel_id, parameter_id: c.parameter_id })),
  );
  const [pick, setPick] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (k: keyof typeof f, v: string | boolean) => setF((x) => ({ ...x, [k]: v }));

  const options = [
    ...master.panels.filter((p) => p.is_active).map((p) => ({ label: `Panel · ${p.code} · ${p.name}`, panel_id: p.id, parameter_id: null })),
    ...master.parameters.filter((p) => p.is_active).map((p) => ({ label: `Parameter · ${p.code} · ${p.name}`, panel_id: null, parameter_id: p.id })),
  ];
  const addPicked = () => {
    const o = options.find((x) => x.label === pick);
    if (!o) return;
    if (!comps.some((c) => c.panel_id === o.panel_id && c.parameter_id === o.parameter_id)) setComps((l) => [...l, { panel_id: o.panel_id, parameter_id: o.parameter_id }]);
    setPick("");
  };

  const save = async () => {
    setErr("");
    const code = toCode(f.code);
    if (!CODE_RE.test(code)) return setErr("Code: capital letters, numbers or _ only.");
    if (!f.name.trim()) return setErr("Enter the name.");
    if (!comps.length) return setErr("Add what this test includes: a panel or parameters.");
    const price = Number(f.price_inr);
    if (f.price_inr.trim() === "" || Number.isNaN(price) || price < 0) return setErr("Enter the price.");
    setBusy(true);
    try {
      const plan = init ? await planTest(init, f.name.trim(), comps) : NOTHING;
      if (!(await confirmReports(plan))) return;
      await saveTest(
        {
          ...(init ? { id: init.id } : {}),
          code,
          name: f.name.trim(),
          category: f.category.trim() || null,
          sample_type: f.sample_type.trim() || null,
          container: f.container.trim() || null,
          tat_hours: f.tat_hours ? Number(f.tat_hours) : null,
          price_inr: price,
          referral_pct: f.referral_pct ? Number(f.referral_pct) : null,
          is_active: f.is_active,
        },
        comps,
        [],
      );
      queueUpdate(plan);
      await onSaved();
      toast({ tone: "success", title: "Test saved", description: f.name.trim() });
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't save.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Drawer open onClose={onClose} width="lg" title={init ? init.name : "New billable test"} subtitle={init?.code} footer={<DrawerFooter onClose={onClose} onSave={() => void save()} busy={busy} />}>
      <div className="flex flex-col gap-4">
        {err ? <Alert tone="danger">{err}</Alert> : null}
        <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
          <Field id="ts-code" label="Code" hint="Typed at registration">
            <Input id="ts-code" value={f.code} onChange={(e) => set("code", toCode(e.target.value))} className="font-mono" />
          </Field>
          <Field id="ts-name" label="Name">
            <Input id="ts-name" value={f.name} onChange={(e) => set("name", e.target.value)} />
          </Field>
        </div>
        <div className="rounded-lg border border-line">
          <div className="flex flex-col gap-2 border-b border-line px-4 py-3 sm:flex-row">
            <Input list="ts-opts" aria-label="Add a panel or parameter" placeholder="Includes: type a panel or parameter" value={pick} onChange={(e) => setPick(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addPicked(); } }} className="h-9 min-h-9 py-1 text-sm" />
            <datalist id="ts-opts">
              {options.map((o) => (
                <option key={o.label} value={o.label} />
              ))}
            </datalist>
            <Button size="sm" variant="secondary" icon={<Plus />} onClick={addPicked} disabled={!options.some((o) => o.label === pick)}>
              Add
            </Button>
          </div>
          {comps.length === 0 ? (
            <p className="px-4 py-3 text-sm text-fg-subtle">Nothing included yet.</p>
          ) : (
            <ul className="divide-y divide-line">
              {comps.map((c, i) => {
                const label = c.panel_id ? `Panel · ${master.panels.find((p) => p.id === c.panel_id)?.name}` : `Parameter · ${master.parameters.find((p) => p.id === c.parameter_id)?.name}`;
                return (
                  <li key={`${c.panel_id}-${c.parameter_id}`} className="flex items-center justify-between px-4 py-2 text-sm">
                    {label}
                    <button type="button" aria-label="Remove" onClick={() => setComps((l) => l.filter((_, j) => j !== i))} className="grid size-8 place-items-center rounded-md text-fg-subtle hover:bg-surface-muted hover:text-danger">
                      <Trash2 className="size-4" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field id="ts-price" label="Price (₹)">
            <Input id="ts-price" inputMode="decimal" value={f.price_inr} onChange={(e) => set("price_inr", e.target.value.replace(/[^\d.]/g, ""))} />
          </Field>
          <Field id="ts-tat" label="Report in (hours)" optional>
            <Input id="ts-tat" inputMode="numeric" value={f.tat_hours} onChange={(e) => set("tat_hours", e.target.value.replace(/\D/g, ""))} />
          </Field>
          <Field id="ts-ref" label="Referral %" optional hint="Doctor's cut on this test, unless the doctor has a different cut for it.">
            <Input id="ts-ref" inputMode="decimal" value={f.referral_pct} onChange={(e) => set("referral_pct", e.target.value.replace(/[^\d.]/g, ""))} />
          </Field>
          <Field id="ts-cat" label="Category" optional>
            <Input id="ts-cat" value={f.category} onChange={(e) => set("category", e.target.value)} />
          </Field>
          <Field id="ts-sample" label="Sample" optional>
            <Input id="ts-sample" value={f.sample_type} onChange={(e) => set("sample_type", e.target.value)} placeholder="Blood, urine…" />
          </Field>
          <Field id="ts-cont" label="Container" optional>
            <Input id="ts-cont" value={f.container} onChange={(e) => set("container", e.target.value)} placeholder="EDTA, plain, fluoride…" />
          </Field>
        </div>
        <Checkbox id="ts-active" checked={f.is_active} onChange={(e) => set("is_active", e.target.checked)} label="Active (shown at registration)" />
      </div>
    </Drawer>
  );
}

/* ---------- Price lists and centres ---------- */

function ListsAndCentres({ master, onChanged }: { master: Master; onChanged: () => Promise<void> }) {
  const { toast } = useFeedback();
  const [centre, setCentre] = useState({ name: "", price_list_id: "" });
  const addCentre = async () => {
    if (!centre.name.trim()) return;
    try {
      await saveCentre({ name: centre.name.trim(), price_list_id: centre.price_list_id || null });
      setCentre({ name: "", price_list_id: "" });
      await onChanged();
    } catch (e) {
      toast({ tone: "danger", title: "Couldn't add", description: e instanceof Error ? e.message : undefined });
    }
  };
  return (
    <div className="grid max-w-2xl gap-6">
      <Card>
        <h2 className="font-semibold text-fg">Collection centres</h2>
        <p className="mt-1 text-sm text-fg-subtle">Places where samples are collected. Every test is billed at its standard price.</p>
        {master.centres.length ? (
          <ul className="mt-4 divide-y divide-line rounded-lg border border-line">
            {master.centres.map((c) => (
              <li key={c.id} className="flex items-center justify-between px-4 py-2.5 text-sm">
                {c.name}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-4 text-sm text-fg-subtle">No centres yet. Everything is billed at the main lab.</p>
        )}
        <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_auto]">
          <Input aria-label="Centre name" placeholder="Centre name" value={centre.name} onChange={(e) => setCentre((c) => ({ ...c, name: e.target.value }))} />
          <Button variant="secondary" icon={<Plus />} onClick={() => void addCentre()}>
            Add
          </Button>
        </div>
      </Card>
    </div>
  );
}

/* ---------- Templates ---------- */

function TemplatesDrawer({ master, onClose, onSaved }: { master: Master; onClose: () => void; onSaved: () => Promise<void> }) {
  const { toast, confirm } = useFeedback();
  const [busy, setBusy] = useState("");
  const add = async (t: (typeof TEMPLATES)[number]) => {
    const ok = await confirm({
      title: `Add ${t.title}?`,
      description: `Creates ${t.params.length} parameters, a panel and a billable test (price ₹0 until you set it). You can rename or change anything afterwards.`,
      confirmLabel: "Add template",
    });
    if (!ok) return;
    setBusy(t.key);
    try {
      await applyTemplate(t, master);
      await onSaved();
      toast({ tone: "success", title: `${t.title} added`, description: "Set its price on the Billable tests tab." });
      onClose();
    } catch (e) {
      toast({ tone: "danger", title: "Couldn't add the template", description: e instanceof Error ? e.message : undefined });
    } finally {
      setBusy("");
    }
  };
  return (
    <Drawer open onClose={onClose} title="Report templates" subtitle="Ready-made structures for special report formats">
      <ul className="flex flex-col gap-3">
        {TEMPLATES.map((t) => {
          const added = master.panels.some((p) => p.code === t.panel.code);
          return (
            <li key={t.key} className="rounded-lg border border-line p-4">
              <p className="font-semibold text-fg">{t.title}</p>
              <p className="mt-1 text-sm text-fg-muted">{t.description}</p>
              <Button size="sm" className="mt-3" variant={added ? "secondary" : "primary"} disabled={added} loading={busy === t.key} onClick={() => void add(t)}>
                {added ? "Already added" : "Add template"}
              </Button>
            </li>
          );
        })}
      </ul>
      <p className="mt-4 text-xs text-fg-subtle">Templates add structure only. Normal values, prices and interpretation text are for the lab to fill in.</p>
    </Drawer>
  );
}

/* ---------- Starter catalogue ---------- */

function StarterDrawer({ master, onClose, onSaved }: { master: Master; onClose: () => void; onSaved: () => Promise<void> }) {
  const { toast } = useFeedback();
  const [progress, setProgress] = useState<{ done: number; total: number; label: string } | null>(null);
  const [error, setError] = useState("");
  const have = new Set(master.parameters.map((p) => p.code));
  const missing = STARTER_PARAMETERS.filter((p) => !have.has(p.code)).length;
  // Once loaded, offer the newer calculations and ranges without touching anything the lab edited.
  const loadedBefore = master.panels.some((p) => STARTER_PANELS.some((sp) => sp.code === p.code));
  const updates = loadedBefore ? planCatalogueUpdate(master) : [];
  // Tests added to the starter list since it was loaded (existing tests are never changed).
  const newTests = loadedBefore ? missingStarterTests(master) : [];
  const runUpdate = async () => {
    setError("");
    setProgress({ done: 0, total: updates.length + newTests.length || 1, label: "Starting" });
    try {
      let current = master;
      if (newTests.length) {
        await loadStarterCatalogue(current, (done, total, label) => setProgress({ done, total, label }));
        current = await loadMaster();
      }
      if (planCatalogueUpdate(current).length) await applyCatalogueUpdate(current, (done, total, label) => setProgress({ done, total, label }));
      await onSaved();
      toast({
        tone: "success",
        title: "Catalogue updated",
        description: newTests.length ? `${newTests.length} new tests added at ₹0. Set their prices on Billable tests.` : "New visits get the added values. Visits already registered keep their rows.",
      });
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. What was saved is kept; run it again to finish.");
      await onSaved();
    } finally {
      setProgress(null);
    }
  };
  const run = async () => {
    setError("");
    setProgress({ done: 0, total: 1, label: "Starting" });
    try {
      await loadStarterCatalogue(master, (done, total, label) => setProgress({ done, total, label }));
      await onSaved();
      toast({ tone: "success", title: "Starter catalogue loaded", description: "Review the ranges and set prices before using it for patients." });
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. What loaded is kept; run it again to finish.");
      await onSaved();
    } finally {
      setProgress(null);
    }
  };
  return (
    <Drawer
      open
      onClose={progress ? () => undefined : onClose}
      width="lg"
      title="Starter test catalogue"
      subtitle="The common routine tests, ready to use"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={Boolean(progress)}>
            Close
          </Button>
          {updates.length || newTests.length ? (
            <Button loading={Boolean(progress)} onClick={() => void runUpdate()}>
              {newTests.length ? `Add ${newTests.length} new test${newTests.length === 1 ? "" : "s"}` : `Apply ${updates.length} update${updates.length === 1 ? "" : "s"}`}
            </Button>
          ) : (
            <Button loading={Boolean(progress)} disabled={missing === 0 || loadedBefore} onClick={() => void run()}>
              {missing === 0 || loadedBefore ? "Up to date" : `Load ${missing} parameters`}
            </Button>
          )}
        </div>
      }
    >
      <div className="flex flex-col gap-4 text-sm">
        {error ? <Alert tone="danger">{error}</Alert> : null}
        {newTests.length ? (
          <div className="rounded-md border border-line">
            <p className="border-b border-line px-3 py-2 font-semibold text-fg">New tests to add ({newTests.length})</p>
            <p className="px-3 pt-2 text-xs text-fg-subtle">Added at ₹0 with their parameters and ranges. Tests you already have are not changed.</p>
            <ul className="max-h-72 columns-1 gap-4 overflow-y-auto px-3 py-2 sm:columns-2">
              {newTests.map((n) => (
                <li key={n} className="break-inside-avoid py-0.5 text-fg">
                  {n}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {updates.length ? (
          <div className="rounded-md border border-line">
            <p className="border-b border-line px-3 py-2 font-semibold text-fg">Updates for the catalogue you loaded</p>
            <ul className="max-h-72 divide-y divide-line overflow-y-auto">
              {updates.map((u, i) => (
                <li key={i} className="px-3 py-2">
                  <span className="font-medium text-fg">{u.label}</span>
                  <span className="block text-xs text-fg-subtle">{u.kind === "ranges" ? "Fills in children's ranges and updates to commonly printed Indian lab intervals" : u.detail}</span>
                </li>
              ))}
            </ul>
            <p className="border-t border-line px-3 py-2 text-xs text-fg-subtle">Only values still exactly as first loaded are changed. Anything your pathologist edited stays as it is. Reports already made change too.</p>
          </div>
        ) : null}
        <p className="text-fg-muted">
          Adds {STARTER_PARAMETERS.length} parameters with units and typical adult reference ranges (by sex where they differ), critical limits for key values, calculated
          results (red cell indices, absolute counts, LDL, VLDL, non-HDL, lipid ratios, indirect bilirubin, globulin, A/G ratio, BUN, eGFR, eAG, UIBC, transferrin saturation), {STARTER_PANELS.length} panels and{" "}
          {STARTER_PANELS.length + STARTER_SINGLE_TESTS.length} billable tests at ₹0.
        </p>
        <div className="grid gap-2 sm:grid-cols-2">
          {STARTER_PANELS.map((p) => (
            <div key={p.code} className="rounded-md border border-line px-3 py-2">
              <p className="font-medium text-fg">{p.test?.name ?? p.name}</p>
              <p className="text-xs text-fg-subtle">{p.params.length} parameters · {p.test?.container}</p>
            </div>
          ))}
        </div>
        <p className="text-fg-muted">Also single tests: {STARTER_SINGLE_TESTS.map((t) => t.name).join(", ")}.</p>
        <Alert tone="warning" title="Review before patient use">
          These are commonly published adult ranges. Your pathologist should check each one against the lab&apos;s own methods and analysers, then set prices on the Billable tests tab. Anything with the same code already in your master is left untouched.
        </Alert>
        {progress ? (
          <div>
            <div className="h-2 overflow-hidden rounded-full bg-surface-muted">
              <div className="h-2 rounded-full bg-accent transition-[width]" style={{ width: `${Math.round((progress.done / progress.total) * 100)}%` }} />
            </div>
            <p className="mt-1.5 text-xs text-fg-subtle">
              {progress.done} of {progress.total} · {progress.label}
            </p>
          </div>
        ) : null}
      </div>
    </Drawer>
  );
}
