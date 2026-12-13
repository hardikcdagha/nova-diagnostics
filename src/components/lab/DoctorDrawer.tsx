"use client";

/**
 * Add or edit a referring doctor: details, their usual cut, and a
 * different cut for particular tests (e.g. 30% on CBC). part "details" shows
 * only the details, part "cut" only the cut; a new doctor gets both.
 * The patient's price never changes; only the doctor's cut does.
 */
import { useEffect, useState } from "react";
import { Trash2, X } from "lucide-react";
import { Button, Checkbox, Drawer, Field, Input, Select, useFeedback } from "@/components/ds";
import { useStaff } from "@/components/admin/AdminLayoutShell";
import { loadDoctorTestRates, saveDoctor, saveDoctorTestRates, type DoctorTestRates } from "@/lib/lab/api";
import { rupees } from "@/lib/lab/logic";
import { doctorName } from "@/lib/lab/people";
import type { LabDoctor } from "@/lib/lab/types";
import { staffSupabase } from "@/lib/supabase/staffClient";

type TestRow = { id: string; name: string; price_inr: number; referral_pct: number | null; is_active: boolean };
/** A test on the doctor's own list, with the % as typed. */
type OwnCut = { test_id: string; pct: string };

const pctText = (n: number) => String(Number(n));

export function DoctorDrawer({ value, part = "all", onClose, onSaved }: { value: LabDoctor | "new"; part?: "all" | "details" | "cut"; onClose: () => void; onSaved: (doctor?: LabDoctor) => Promise<void> }) {
  const { toast, confirm } = useFeedback();
  const { canEdit } = useStaff();
  const init = value === "new" ? null : value;
  const showDetails = part !== "cut" || !init;
  const showCut = part !== "details" || !init;
  const [f, setF] = useState({
    name: init?.name ?? "",
    qualification: init?.qualification ?? "",
    clinic: init?.clinic ?? "",
    lab_prefix: init?.lab_prefix ?? "",
    mobile: init?.mobile ?? "",
    email: init?.email ?? "",
    referral_pct: init?.referral_pct?.toString() ?? "",
    is_active: init?.is_active ?? true,
  });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f, v: string | boolean) => setF((x) => ({ ...x, [k]: v }));

  // The lab number prefix can be set once its database update is applied.
  const [prefixReady, setPrefixReady] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    void staffSupabase
      .from("lab_doctors")
      .select("lab_prefix")
      .limit(1)
      .then(({ error }) => {
        if (live) setPrefixReady(!error);
      });
    return () => {
      live = false;
    };
  }, []);

  // Different cut for particular tests. status is "missing" until the doctor-test-rates update is applied.
  const [tests, setTests] = useState<TestRow[] | null>(null);
  const [status, setStatus] = useState<DoctorTestRates["status"]>("ok");
  const [cuts, setCuts] = useState<OwnCut[]>([]);
  // A new doctor saved on an earlier try whose test cuts then failed: a retry updates that row instead of adding a second doctor.
  const [createdId, setCreatedId] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void (async () => {
      // A new doctor has no cuts yet; the all-zero id just checks the table is there.
      const [t, r] = await Promise.all([
        staffSupabase.from("lab_tests").select("id, name, price_inr, referral_pct, is_active").order("name"),
        loadDoctorTestRates(init?.id ?? "00000000-0000-0000-0000-000000000000"),
      ]);
      if (!live) return;
      const list = ((t.data ?? []) as TestRow[]).map((x) => ({ ...x, price_inr: Number(x.price_inr), referral_pct: x.referral_pct != null ? Number(x.referral_pct) : null }));
      const mine = (init && r.rates.get(init.id)) || new Map<string, number>();
      setTests(list);
      setStatus(r.status);
      const name = (id: string) => list.find((x) => x.id === id)?.name ?? "";
      setCuts([...mine.entries()].map(([test_id, v]) => ({ test_id, pct: pctText(v) })).sort((a, b) => name(a.test_id).localeCompare(name(b.test_id))));
    })();
    return () => {
      live = false;
    };
  }, [init]);
  const testOf = (id: string) => tests?.find((t) => t.id === id);
  const usual = f.referral_pct.trim() === "" ? null : Number(f.referral_pct);
  /** What a test pays this doctor when it's not on their own list. */
  const otherwise = (t: TestRow) => (t.referral_pct != null ? { pct: t.referral_pct } : usual != null ? { pct: usual } : null);
  const addable = (tests ?? []).filter((t) => t.is_active && !cuts.some((c) => c.test_id === t.id));

  const save = async () => {
    // Until the doctor's cuts have loaded, the list is empty, and saving it would remove them all.
    if (!tests) return toast({ tone: "warning", title: "Still loading this doctor's test cuts", description: "Try again in a moment." });
    if (!f.name.trim()) return toast({ tone: "warning", title: "Enter the doctor's name" });
    if (f.referral_pct && !(Number(f.referral_pct) >= 0 && Number(f.referral_pct) <= 100)) return toast({ tone: "warning", title: "The usual % must be between 0 and 100" });
    const bad = cuts.find((c) => c.pct.trim() === "" || !(Number(c.pct) >= 0 && Number(c.pct) <= 100));
    if (bad) return toast({ tone: "warning", title: `Type a % from 0 to 100 for ${testOf(bad.test_id)?.name ?? "each test"}`, description: "Or remove that test from the list." });
    const prefix = f.lab_prefix.trim();
    if (prefixReady && prefix) {
      if (prefix.length < 2) return toast({ tone: "warning", title: "Use 2 to 5 letters for the lab number", description: "For example SH for Shree Hospital." });
      if (prefix === "NV") return toast({ tone: "warning", title: "NV is Nova's own prefix", description: "Leave the box blank to use NV, or choose other letters." });
      const { data: taken } = await staffSupabase.from("lab_doctors").select("id, name").eq("lab_prefix", prefix);
      const other = ((taken ?? []) as Array<{ id: string; name: string }>).find((d) => d.id !== (init?.id ?? createdId));
      if (other) return toast({ tone: "warning", title: `${prefix} is already used by ${other.name}`, description: "Choose different letters." });
    }
    setBusy(true);
    try {
      const id = init?.id ?? createdId;
      const saved = await saveDoctor({
        ...(id ? { id } : {}),
        name: doctorName(f.name),
        qualification: f.qualification.trim() || null,
        clinic: f.clinic.trim() || null,
        ...(prefixReady ? { lab_prefix: prefix || null } : {}),
        mobile: f.mobile.trim() || null,
        email: f.email.trim() || null,
        referral_pct: f.referral_pct ? Number(f.referral_pct) : null,
        is_active: f.is_active,
      });
      if (!init) setCreatedId(saved.id);
      if (status === "ok") await saveDoctorTestRates(saved.id, new Map(cuts.map((c) => [c.test_id, Number(c.pct)])));
      await onSaved(saved);
      toast({ tone: "success", title: showDetails && !showCut ? "Details saved" : !showDetails ? "Cut saved" : "Doctor saved" });
      onClose();
    } catch (e) {
      toast({ tone: "danger", title: "Couldn't save", description: e instanceof Error ? e.message : undefined });
    } finally {
      setBusy(false);
    }
  };
  // Orders keep the doctor's name as printed, so removing a doctor never changes past reports or statements.
  const remove = async () => {
    if (!init) return;
    const ok = await confirm({
      title: `Remove ${init.name}?`,
      description: "They leave the Referred by list. Past orders and doctor statements keep their name. This can't be undone; to hide them for now, untick Active instead.",
      confirmLabel: "Remove doctor",
      tone: "danger",
    });
    if (!ok) return;
    setBusy(true);
    const { error } = await staffSupabase.from("lab_doctors").delete().eq("id", init.id);
    setBusy(false);
    if (error) return toast({ tone: "danger", title: "Couldn't remove", description: error.message });
    await onSaved();
    toast({ tone: "success", title: `${init.name} removed` });
    onClose();
  };
  return (
    <Drawer open onClose={onClose} title={!init ? "New doctor" : showCut && !showDetails ? `Cut for ${init.name}` : `${init.name}'s details`} footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={busy} disabled={!tests} onClick={() => void save()}>
            Save
          </Button>
        </div>
      }>
      <div className="flex flex-col gap-4">
        {showDetails ? (
          <>
        <Field id="dr-name" label="Name">
          <Input id="dr-name" value={f.name} onChange={(e) => set("name", e.target.value)} placeholder="Dr. …" />
        </Field>
        <Field id="dr-qual" label="Qualification" optional>
          <Input id="dr-qual" value={f.qualification} onChange={(e) => set("qualification", e.target.value)} placeholder="MBBS, MD" />
        </Field>
        <Field id="dr-clinic" label="Clinic or hospital" optional>
          <Input id="dr-clinic" value={f.clinic} onChange={(e) => set("clinic", e.target.value)} />
        </Field>
        <Field
          id="dr-prefix"
          label="Lab numbers start with"
          optional
          hint={
            prefixReady === false
              ? "This needs one database update first."
              : init?.lab_prefix && f.lab_prefix === init.lab_prefix
                ? `Orders from this referrer are numbered ${f.lab_prefix}-00001, ${f.lab_prefix}-00002 and so on, counted separately.`
                : f.lab_prefix.length >= 2
                  ? `New orders from this referrer are numbered ${f.lab_prefix}-00001, ${f.lab_prefix}-00002 and so on. Earlier orders keep their number.`
                  : "Leave blank to use NV. Type SH, for example, to number this referrer's orders SH-00001, SH-00002."
          }
        >
          <Input
            id="dr-prefix"
            value={f.lab_prefix}
            disabled={!prefixReady}
            autoComplete="off"
            placeholder="NV"
            onChange={(e) => set("lab_prefix", e.target.value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 5))}
            className="font-mono"
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field id="dr-mobile" label="Mobile" optional>
            <Input id="dr-mobile" inputMode="tel" value={f.mobile} onChange={(e) => set("mobile", e.target.value)} />
          </Field>
          <Field id="dr-email" label="Email" optional>
            <Input id="dr-email" type="email" value={f.email} onChange={(e) => set("email", e.target.value)} />
          </Field>
        </div>
        <Checkbox id="dr-active" checked={f.is_active} onChange={(e) => set("is_active", e.target.checked)} label="Active (shown in Referred by)" />
          </>
        ) : null}
        {showCut ? (
          <>
        <Field id="dr-pct" label="Usual cut %" optional hint="Used for every test, unless the test is listed below or has its own % in Test catalogue. Every order's cut is worked out from this.">
          <span className="relative block w-32">
            <Input id="dr-pct" inputMode="decimal" value={f.referral_pct} onChange={(e) => set("referral_pct", e.target.value.replace(/[^\d.]/g, ""))} className="pr-8 text-right tabular" />
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-fg-subtle">%</span>
          </span>
        </Field>
        <section aria-labelledby="dr-cuts" className="flex flex-col gap-2 rounded-md border border-line p-3">
          <div>
            <h3 id="dr-cuts" className="text-sm font-medium text-fg">
              Different cut for these tests <span className="font-normal text-fg-subtle">(optional)</span>
            </h3>
            <p className="mt-0.5 text-xs text-fg-subtle">
              Only add tests where this doctor&apos;s cut is not the usual %. The patient still pays the normal price.
            </p>
          </div>
          {!tests ? (
            <p className="text-sm text-fg-subtle">Loading tests…</p>
          ) : status === "missing" ? (
            <p className="text-sm text-fg-subtle">This needs one database update first. Until then the usual % (or the test&apos;s own %) is used for every test.</p>
          ) : status === "error" ? (
            <p className="text-sm text-danger">Couldn&apos;t load this doctor&apos;s test cuts, so they can&apos;t be changed right now. Close and open the doctor again. Saving keeps their cuts as they are.</p>
          ) : (
            <>
              {cuts.length ? (
                <ul className="flex flex-col divide-y divide-line">
                  {cuts.map((c) => {
                    const t = testOf(c.test_id);
                    const pct = c.pct.trim() === "" ? null : Number(c.pct);
                    return (
                      <li key={c.test_id} className="flex items-center gap-2 py-1.5">
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm text-fg">{t?.name ?? "Removed test"}</span>
                          <span className="block text-xs text-fg-subtle tabular">
                            {t ? `${rupees(t.price_inr)} test` : ""}
                            {t && pct != null && pct >= 0 && pct <= 100 ? ` · cut ${rupees(Math.round((t.price_inr * pct) / 100))}` : ""}
                          </span>
                        </span>
                        <span className="relative w-20 shrink-0">
                          <Input
                            aria-label={`Cut % on ${t?.name ?? "this test"}`}
                            inputMode="decimal"
                            value={c.pct}
                            onChange={(e) => {
                              const v = e.target.value.replace(/[^\d.]/g, "").slice(0, 5);
                              setCuts((list) => list.map((x) => (x.test_id === c.test_id ? { ...x, pct: v } : x)));
                            }}
                            className="h-9 min-h-9 pr-6 text-right tabular"
                          />
                          <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-sm text-fg-subtle">%</span>
                        </span>
                        <button
                          type="button"
                          aria-label={`Remove ${t?.name ?? "this test"} from the list`}
                          onClick={() => setCuts((list) => list.filter((x) => x.test_id !== c.test_id))}
                          className="grid size-8 shrink-0 place-items-center rounded-md text-fg-subtle hover:bg-surface-muted hover:text-fg"
                        >
                          <X className="size-4" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
              <Select
                aria-label="Add a test with a different cut"
                value=""
                onChange={(e) => {
                  const t = testOf(e.target.value);
                  if (!t) return;
                  const o = otherwise(t);
                  setCuts((list) => [...list, { test_id: t.id, pct: o ? pctText(o.pct) : "" }]);
                }}
              >
                <option value="">+ Add a test…</option>
                {addable.map((t) => {
                  const o = otherwise(t);
                  return (
                    <option key={t.id} value={t.id}>
                      {t.name} ({rupees(t.price_inr)}{o ? `, now ${pctText(o.pct)}%` : ""})
                    </option>
                  );
                })}
              </Select>
              <p className="text-xs text-fg-subtle">
                Tests not listed use the test&apos;s own % if it has one, otherwise {usual != null ? `${pctText(usual)}%` : "the usual %"}. New orders use these; past orders keep their saved cut.
              </p>
            </>
          )}
        </section>
          </>
        ) : null}
        {init && canEdit && showDetails ? (
          <Button variant="secondary" size="sm" icon={<Trash2 />} disabled={busy} onClick={() => void remove()} className="self-start border-danger/40 text-danger hover:bg-danger-soft hover:text-danger">
            Remove doctor
          </Button>
        ) : null}
      </div>
    </Drawer>
  );
}
