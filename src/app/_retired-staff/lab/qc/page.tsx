"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CheckCircle2, CircleSlash, Plus, ShieldCheck, TriangleAlert } from "lucide-react";
import { Alert, Badge, Button, Card, Drawer, EmptyState, Field, Input, Select, Skeleton, Table, TBody, TD, TH, THead, TR, Textarea, useFeedback } from "@/components/ds";
import { explain, LabError } from "@/lib/lab/api";
import { RULE_TEXT, westgard, zScore, type QcOutcome } from "@/lib/lab/qc";
import { staffSupabase as db } from "@/lib/supabase/staffClient";
import { todayIST } from "@/lib/staff";

type Material = { id: string; name: string; level: string | null; lot_no: string; expiry_date: string | null; is_active: boolean };
type Target = { material_id: string; parameter_id: string; mean: number; sd: number };
type Param = { id: string; code: string; name: string; unit: string | null; decimals: number };
type Run = { id: string; material_id: string; parameter_id: string; value: number; outcome: QcOutcome; rules: string[]; instrument: string | null; action_note: string | null; run_at: string };

const OUTCOME = {
  accepted: { label: "Accepted", tone: "success" as const, icon: CheckCircle2 },
  warning: { label: "Warning", tone: "warning" as const, icon: TriangleAlert },
  rejected: { label: "Rejected", tone: "danger" as const, icon: CircleSlash },
};

function must<T>(res: { data: T | null; error: { message?: string } | null }, msg: string): T {
  if (res.error) throw new LabError(explain(res.error, msg));
  return res.data as T;
}

export default function QcPage() {
  const { toast } = useFeedback();
  const [materials, setMaterials] = useState<Material[] | null>(null);
  const [targets, setTargets] = useState<Target[]>([]);
  const [params, setParams] = useState<Param[]>([]);
  const [runs, setRuns] = useState<Run[]>([]);
  const [error, setError] = useState("");
  const [series, setSeries] = useState<{ material_id: string; parameter_id: string } | null>(null);
  const [drawer, setDrawer] = useState<"material" | "target" | null>(null);
  const [entry, setEntry] = useState({ value: "", instrument: "", note: "" });
  const [busy, setBusy] = useState(false);
  const [noteFor, setNoteFor] = useState<Run | null>(null);

  const load = useCallback(async () => {
    try {
      const [m, t, p] = await Promise.all([
        db.from("lab_qc_materials").select("*").order("name"),
        db.from("lab_qc_targets").select("*"),
        db.from("lab_parameters").select("id, code, name, unit, decimals").eq("is_active", true).order("name"),
      ]);
      const mats = must(m, "Couldn't load QC materials.") as Material[];
      const tg = must(t, "Couldn't load QC targets.") as Target[];
      setMaterials(mats);
      setTargets(tg);
      setParams(must(p, "Couldn't load parameters.") as Param[]);
      setSeries((cur) => cur ?? (tg[0] ? { material_id: tg[0].material_id, parameter_id: tg[0].parameter_id } : null));
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load QC.");
      setMaterials([]);
    }
  }, []);

  const loadRuns = useCallback(async () => {
    if (!series) return setRuns([]);
    const r = await db.from("lab_qc_runs").select("*").eq("material_id", series.material_id).eq("parameter_id", series.parameter_id).order("run_at", { ascending: false }).limit(40);
    setRuns(r.error ? [] : ((r.data ?? []) as Run[]).reverse());
  }, [series]);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);
  useEffect(() => {
    void Promise.resolve().then(loadRuns);
  }, [loadRuns]);

  const target = series ? targets.find((t) => t.material_id === series.material_id && t.parameter_id === series.parameter_id) : undefined;
  const param = series ? params.find((p) => p.id === series.parameter_id) : undefined;
  const material = series ? materials?.find((m) => m.id === series.material_id) : undefined;

  const preview = useMemo(() => {
    const n = Number(entry.value);
    if (!target || entry.value.trim() === "" || Number.isNaN(n)) return null;
    return westgard(runs.slice(-9).map((r) => Number(r.value)), n, Number(target.mean), Number(target.sd));
  }, [entry.value, runs, target]);

  const todayRuns = runs.filter((r) => new Date(r.run_at).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) === todayIST());

  const saveRun = async () => {
    if (!series || !target || !preview) return;
    if (preview.outcome === "rejected" && !entry.note.trim()) {
      toast({ tone: "warning", title: "Add what you did", description: "A rejected QC run needs an action note, e.g. recalibrated and reran." });
      return;
    }
    setBusy(true);
    try {
      must(
        await db.from("lab_qc_runs").insert({
          material_id: series.material_id,
          parameter_id: series.parameter_id,
          value: Number(entry.value),
          outcome: preview.outcome,
          rules: preview.rules,
          instrument: entry.instrument.trim() || null,
          action_note: entry.note.trim() || null,
        }),
        "Couldn't save the QC run.",
      );
      setEntry((e) => ({ ...e, value: "", note: "" }));
      await loadRuns();
      toast({ tone: preview.outcome === "accepted" ? "success" : preview.outcome === "warning" ? "warning" : "danger", title: `QC ${OUTCOME[preview.outcome].label.toLowerCase()}` });
    } catch (e) {
      toast({ tone: "danger", title: "Couldn't save", description: e instanceof Error ? e.message : undefined });
    } finally {
      setBusy(false);
    }
  };

  const seriesOptions = targets.map((t) => {
    const m = materials?.find((x) => x.id === t.material_id);
    const p = params.find((x) => x.id === t.parameter_id);
    return { key: `${t.material_id}|${t.parameter_id}`, label: `${p?.name ?? "?"} · ${m?.name ?? "?"}${m?.level ? ` ${m.level}` : ""} (lot ${m?.lot_no ?? "?"})` };
  });

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-fg">Quality control</h1>
          <p className="mt-1 text-sm text-fg-subtle">Daily control runs checked against Westgard rules, with a Levey-Jennings chart.</p>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" icon={<Plus />} onClick={() => setDrawer("material")} disabled={!materials}>
            Control lot
          </Button>
          <Button size="sm" icon={<Plus />} onClick={() => setDrawer("target")} disabled={!materials?.length}>
            Target
          </Button>
        </div>
      </div>

      {error ? <Alert tone="danger">{error}</Alert> : null}

      {!materials ? (
        <Skeleton className="h-80 w-full" />
      ) : targets.length === 0 ? (
        <Card padded={false}>
          <EmptyState
            icon={<ShieldCheck />}
            title={materials.length ? "Add a target" : "Set up QC"}
            description={materials.length ? "Enter the expected mean and SD for each parameter on this control lot (from the insert sheet or your own 20 runs)." : "Add your control material and lot, then its target mean and SD for each parameter."}
            action={
              <Button icon={<Plus />} onClick={() => setDrawer(materials.length ? "target" : "material")}>
                {materials.length ? "Add a target" : "Add a control lot"}
              </Button>
            }
          />
        </Card>
      ) : (
        <>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="sm:w-[28rem]">
              <Select
                aria-label="Control series"
                value={series ? `${series.material_id}|${series.parameter_id}` : ""}
                onChange={(e) => {
                  const [material_id, parameter_id] = e.target.value.split("|");
                  setSeries({ material_id, parameter_id });
                }}
              >
                {seriesOptions.map((o) => (
                  <option key={o.key} value={o.key}>
                    {o.label}
                  </option>
                ))}
              </Select>
            </div>
            {target ? (
              <p className="text-sm text-fg-muted">
                Target {Number(target.mean)} ± {Number(target.sd)} {param?.unit ?? ""}
                {material?.expiry_date ? ` · lot expires ${material.expiry_date}` : ""}
              </p>
            ) : null}
          </div>

          <div className="grid gap-6 lg:grid-cols-[22rem_1fr]">
            <Card>
              <h2 className="font-semibold text-fg">Enter today&apos;s QC</h2>
              <p className="mt-1 text-sm text-fg-subtle">{todayRuns.length ? `${todayRuns.length} run${todayRuns.length === 1 ? "" : "s"} today` : "No run yet today"}</p>
              <div className="mt-4 flex flex-col gap-3">
                <Field id="qc-value" label={`Result${param?.unit ? ` (${param.unit})` : ""}`}>
                  <Input id="qc-value" inputMode="decimal" value={entry.value} onChange={(e) => setEntry((x) => ({ ...x, value: e.target.value.replace(/[^\d.-]/g, "") }))} className="tabular" />
                </Field>
                <Field id="qc-inst" label="Instrument" optional>
                  <Input id="qc-inst" value={entry.instrument} onChange={(e) => setEntry((x) => ({ ...x, instrument: e.target.value }))} />
                </Field>
                {preview ? (
                  <Alert tone={OUTCOME[preview.outcome].tone === "success" ? "success" : OUTCOME[preview.outcome].tone === "warning" ? "warning" : "danger"} title={`${OUTCOME[preview.outcome].label} · ${preview.z >= 0 ? "+" : ""}${preview.z.toFixed(2)} SD`}>
                    {preview.rules.length ? preview.rules.map((r) => RULE_TEXT[r]).join(" ") : "Within limits. Patient samples can run."}
                  </Alert>
                ) : null}
                {preview && preview.outcome !== "accepted" ? (
                  <Field id="qc-note" label="Action taken" optional={preview.outcome === "warning"}>
                    <Textarea id="qc-note" rows={2} value={entry.note} onChange={(e) => setEntry((x) => ({ ...x, note: e.target.value }))} placeholder="e.g. Rechecked reagent, recalibrated, reran control: OK" />
                  </Field>
                ) : null}
                <Button loading={busy} disabled={!preview} onClick={() => void saveRun()}>
                  Save QC run
                </Button>
              </div>
            </Card>

            <Card>
              <div className="flex items-baseline justify-between">
                <h2 className="font-semibold text-fg">Levey-Jennings chart</h2>
                <span className="text-xs text-fg-subtle">Last {runs.length} runs</span>
              </div>
              {target && runs.length ? <LJChart runs={runs} mean={Number(target.mean)} sd={Number(target.sd)} decimals={param?.decimals ?? 1} /> : <p className="mt-6 text-sm text-fg-subtle">Runs appear here as you enter them.</p>}
            </Card>
          </div>

          {runs.length ? (
            <Card padded={false} className="overflow-hidden">
              <h2 className="border-b border-line px-5 py-3 font-semibold text-fg">Run log</h2>
              <Table>
                <THead>
                  <tr>
                    <TH>When</TH>
                    <TH className="text-right">Value</TH>
                    <TH className="text-right">SD</TH>
                    <TH>Outcome</TH>
                    <TH>Action</TH>
                  </tr>
                </THead>
                <TBody>
                  {[...runs].reverse().map((r) => {
                    const o = OUTCOME[r.outcome];
                    const Icon = o.icon;
                    return (
                      <TR key={r.id}>
                        <TD className="whitespace-nowrap text-sm">{new Date(r.run_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</TD>
                        <TD className="text-right tabular">{Number(r.value)}</TD>
                        <TD className="text-right tabular text-sm">{target ? zScore(Number(r.value), Number(target.mean), Number(target.sd)).toFixed(2) : ""}</TD>
                        <TD>
                          <Badge tone={o.tone}>
                            <Icon className="size-3.5" aria-hidden="true" />
                            {o.label}
                            {r.rules.length ? ` · ${r.rules.join(", ")}` : ""}
                          </Badge>
                        </TD>
                        <TD className="text-sm text-fg-muted">
                          {r.action_note ?? (r.outcome !== "accepted" ? (
                            <button type="button" onClick={() => setNoteFor(r)} className="font-medium text-accent hover:underline">
                              Add action
                            </button>
                          ) : null)}
                        </TD>
                      </TR>
                    );
                  })}
                </TBody>
              </Table>
            </Card>
          ) : null}
        </>
      )}

      {drawer === "material" ? <MaterialDrawer onClose={() => setDrawer(null)} onSaved={load} /> : null}
      {drawer === "target" && materials ? <TargetDrawer materials={materials} params={params} onClose={() => setDrawer(null)} onSaved={load} /> : null}
      {noteFor ? <NoteDrawer run={noteFor} onClose={() => setNoteFor(null)} onSaved={loadRuns} /> : null}
    </div>
  );
}

/** Levey-Jennings: mean line, ±1/2/3 SD guides, one line of points, outcome shown by marker colour and shape. */
function LJChart({ runs, mean, sd, decimals }: { runs: Run[]; mean: number; sd: number; decimals: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 640;
  const H = 260;
  const pad = { l: 56, r: 16, t: 12, b: 28 };
  const zs = runs.map((r) => zScore(Number(r.value), mean, sd));
  const lim = Math.max(3.5, ...zs.map((z) => Math.abs(z) + 0.3));
  const x = (i: number) => (runs.length === 1 ? (pad.l + W - pad.r) / 2 : pad.l + (i / (runs.length - 1)) * (W - pad.l - pad.r));
  const y = (z: number) => pad.t + ((lim - z) / (2 * lim)) * (H - pad.t - pad.b);
  const guides = [-3, -2, -1, 0, 1, 2, 3];
  const hr = hover != null ? runs[hover] : null;
  return (
    <div className="relative mt-3">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`Levey-Jennings chart of ${runs.length} QC runs`} onMouseLeave={() => setHover(null)}>
        {guides.map((g) => (
          <g key={g}>
            <line x1={pad.l} x2={W - pad.r} y1={y(g)} y2={y(g)} className={g === 0 ? "stroke-fg-subtle" : Math.abs(g) === 3 ? "stroke-danger/50" : Math.abs(g) === 2 ? "stroke-warning/60" : "stroke-line"} strokeWidth={g === 0 ? 1.5 : 1} strokeDasharray={g === 0 ? undefined : "4 4"} />
            <text x={pad.l - 8} y={y(g) + 4} textAnchor="end" className="fill-fg-subtle text-[10px]">
              {g === 0 ? (mean).toFixed(decimals) : `${g > 0 ? "+" : ""}${g}SD`}
            </text>
          </g>
        ))}
        <path d={zs.map((z, i) => `${i ? "L" : "M"}${x(i)},${y(z)}`).join(" ")} fill="none" className="stroke-accent" strokeWidth="2" />
        {zs.map((z, i) => {
          const o = runs[i].outcome;
          return (
            <g key={runs[i].id}>
              {o === "rejected" ? (
                <rect x={x(i) - 5.5} y={y(z) - 5.5} width="11" height="11" className="fill-danger stroke-surface" strokeWidth="2" />
              ) : (
                <circle cx={x(i)} cy={y(z)} r={hover === i ? 7 : 5.5} className={`${o === "warning" ? "fill-warning" : "fill-accent"} stroke-surface`} strokeWidth="2" />
              )}
              <rect x={x(i) - 10} y={pad.t} width="20" height={H - pad.t - pad.b} fill="transparent" onMouseEnter={() => setHover(i)} />
            </g>
          );
        })}
      </svg>
      {hr && hover != null ? (
        <div className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full rounded-md bg-ink-900 px-2.5 py-1.5 text-xs text-white shadow-md" style={{ left: `${(x(hover) / W) * 100}%`, top: `${(y(zs[hover]) / H) * 100}%`, marginTop: -10 }}>
          <b>{Number(hr.value)}</b> ({zs[hover] >= 0 ? "+" : ""}
          {zs[hover].toFixed(2)} SD) · {OUTCOME[hr.outcome].label}
          <span className="block text-white/70">{new Date(hr.run_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</span>
        </div>
      ) : null}
      <p className="mt-1 flex flex-wrap gap-4 text-xs text-fg-subtle">
        <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-accent" aria-hidden="true" /> Accepted</span>
        <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-warning" aria-hidden="true" /> Warning (1-2s)</span>
        <span className="inline-flex items-center gap-1.5"><span className="size-2.5 bg-danger" aria-hidden="true" /> Rejected</span>
      </p>
    </div>
  );
}

function MaterialDrawer({ onClose, onSaved }: { onClose: () => void; onSaved: () => Promise<void> }) {
  const { toast } = useFeedback();
  const [f, setF] = useState({ name: "", level: "", lot_no: "", expiry_date: "" });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (f.name.trim().length < 2 || !f.lot_no.trim()) return toast({ tone: "warning", title: "Enter the control name and lot number" });
    setBusy(true);
    const res = await db.from("lab_qc_materials").insert({ name: f.name.trim(), level: f.level.trim() || null, lot_no: f.lot_no.trim(), expiry_date: f.expiry_date || null });
    setBusy(false);
    if (res.error) return toast({ tone: "danger", title: "Couldn't save", description: explain(res.error, "Please try again.") });
    await onSaved();
    onClose();
  };
  return (
    <Drawer open onClose={onClose} title="Add a control lot" footer={<div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} onClick={() => void save()}>Save</Button></div>}>
      <div className="flex flex-col gap-4">
        <Field id="qm-name" label="Control material"><Input id="qm-name" value={f.name} onChange={(e) => setF((x) => ({ ...x, name: e.target.value }))} placeholder="e.g. Haematology control, Biochemistry control" /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field id="qm-level" label="Level" optional><Input id="qm-level" value={f.level} onChange={(e) => setF((x) => ({ ...x, level: e.target.value }))} placeholder="Low / Normal / High" /></Field>
          <Field id="qm-lot" label="Lot number"><Input id="qm-lot" value={f.lot_no} onChange={(e) => setF((x) => ({ ...x, lot_no: e.target.value }))} /></Field>
        </div>
        <Field id="qm-exp" label="Expiry" optional><Input id="qm-exp" type="date" value={f.expiry_date} onChange={(e) => setF((x) => ({ ...x, expiry_date: e.target.value }))} /></Field>
      </div>
    </Drawer>
  );
}

function TargetDrawer({ materials, params, onClose, onSaved }: { materials: Material[]; params: Param[]; onClose: () => void; onSaved: () => Promise<void> }) {
  const { toast } = useFeedback();
  const [f, setF] = useState({ material_id: materials[0]?.id ?? "", parameter_id: params[0]?.id ?? "", mean: "", sd: "" });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const mean = Number(f.mean);
    const sd = Number(f.sd);
    if (!f.material_id || !f.parameter_id || f.mean === "" || Number.isNaN(mean)) return toast({ tone: "warning", title: "Choose the lot and parameter, and enter the mean" });
    if (!(sd > 0)) return toast({ tone: "warning", title: "The SD must be above 0" });
    setBusy(true);
    const res = await db.from("lab_qc_targets").upsert({ material_id: f.material_id, parameter_id: f.parameter_id, mean, sd }, { onConflict: "material_id,parameter_id" });
    setBusy(false);
    if (res.error) return toast({ tone: "danger", title: "Couldn't save", description: explain(res.error, "Please try again.") });
    await onSaved();
    onClose();
  };
  return (
    <Drawer open onClose={onClose} title="QC target" subtitle="Expected mean and SD for one parameter on one lot" footer={<div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} onClick={() => void save()}>Save</Button></div>}>
      <div className="flex flex-col gap-4">
        <Field id="qt-mat" label="Control lot">
          <Select id="qt-mat" value={f.material_id} onChange={(e) => setF((x) => ({ ...x, material_id: e.target.value }))}>
            {materials.map((m) => <option key={m.id} value={m.id}>{m.name}{m.level ? ` ${m.level}` : ""} (lot {m.lot_no})</option>)}
          </Select>
        </Field>
        <Field id="qt-par" label="Parameter">
          <Select id="qt-par" value={f.parameter_id} onChange={(e) => setF((x) => ({ ...x, parameter_id: e.target.value }))}>
            {params.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.code})</option>)}
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field id="qt-mean" label="Mean"><Input id="qt-mean" inputMode="decimal" value={f.mean} onChange={(e) => setF((x) => ({ ...x, mean: e.target.value }))} /></Field>
          <Field id="qt-sd" label="SD"><Input id="qt-sd" inputMode="decimal" value={f.sd} onChange={(e) => setF((x) => ({ ...x, sd: e.target.value }))} /></Field>
        </div>
        <p className="text-xs text-fg-subtle">Use the values on the control&apos;s insert sheet to start. Once you have 20 of your own runs, set the mean and SD from those.</p>
      </div>
    </Drawer>
  );
}

function NoteDrawer({ run, onClose, onSaved }: { run: Run; onClose: () => void; onSaved: () => Promise<void> }) {
  const { toast } = useFeedback();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!note.trim()) return;
    setBusy(true);
    const res = await db.from("lab_qc_runs").update({ action_note: note.trim() }).eq("id", run.id);
    setBusy(false);
    if (res.error) return toast({ tone: "danger", title: "Couldn't save", description: explain(res.error, "Please try again.") });
    await onSaved();
    onClose();
  };
  return (
    <Drawer open onClose={onClose} title="Action taken" subtitle={`QC value ${Number(run.value)} · ${run.rules.join(", ")}`} footer={<div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} onClick={() => void save()}>Save</Button></div>}>
      <Field id="qn-note" label="What was done"><Textarea id="qn-note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
    </Drawer>
  );
}
