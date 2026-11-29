"use client";

/**
 * Patients: search anyone by name, mobile or lab number across all history,
 * see every visit, and enter results or start a new report from one place.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ClipboardList, MessageCircle, Pencil, Phone, Plus, Search, UserRound } from "lucide-react";
import { Alert, Badge, Button, Card, EmptyState, Field, Input, Segmented, Skeleton, useFeedback } from "@/components/ds";
import { explain } from "@/lib/lab/api";
import { formatAge, rupees } from "@/lib/lab/logic";
import { staffSupabase as db } from "@/lib/supabase/staffClient";
import { whatsappLink } from "@/lib/staff";
import { isValidIndianMobile, normalizeIndianMobile } from "@/lib/utils";

type Visit = {
  id: string;
  lab_no: string;
  visit_date: string;
  created_at: string;
  patient_id: string | null;
  patient_name: string;
  age_years: number | null;
  age_months: number | null;
  age_days: number | null;
  sex: string;
  mobile: string | null;
  email: string | null;
  address: string | null;
  doctor_name: string | null;
  status: string;
  lab_visit_tests: Array<{ test_name: string; status: string }>;
  lab_results: Array<{ status: string }>;
  lab_invoices: Array<{ id: string; total_inr: number }> | { id: string; total_inr: number } | null;
};
type Person = { key: string; name: string; mobile: string | null; visits: Visit[] };

const STAGE = {
  pending: { label: "Results pending", tone: "warning" as const },
  verify: { label: "To verify", tone: "info" as const },
  publish: { label: "Ready to publish", tone: "accent" as const },
  published: { label: "Published", tone: "success" as const },
  cancelled: { label: "Cancelled", tone: "neutral" as const },
};
function stage(v: Visit): keyof typeof STAGE {
  if (v.status === "cancelled") return "cancelled";
  if (v.status === "published") return "published";
  if (!v.lab_results.length || v.lab_results.some((r) => r.status === "pending")) return "pending";
  if (v.lab_results.some((r) => r.status !== "verified")) return "verify";
  return "publish";
}
const personKey = (v: Visit) => v.patient_id ?? `${v.mobile ?? "-"}|${v.patient_name.trim().toLowerCase()}`;
const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export default function PatientsPage() {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [visits, setVisits] = useState<Visit[] | null>(null);
  const [balances, setBalances] = useState<Record<string, number>>({});
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [reload, setReload] = useState(0);

  // Global search in the top bar lands here with ?q= (and ?p= for one patient).
  // It also sends an event when this page is already open, since the page stays mounted.
  useEffect(() => {
    const apply = (qs: string | null, p: string | null) => {
      if (qs) setQ(qs);
      setSelected(p);
    };
    const params = new URLSearchParams(window.location.search);
    void Promise.resolve().then(() => apply(params.get("q"), params.get("p")));
    const onSearch = (e: Event) => {
      const d = (e as CustomEvent<{ q: string; p: string | null }>).detail;
      apply(d.q, d.p);
    };
    window.addEventListener("nova:patient-search", onSearch);
    return () => window.removeEventListener("nova:patient-search", onSearch);
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => setQuery(q.trim()), 250);
    return () => window.clearTimeout(t);
  }, [q]);

  useEffect(() => {
    // A slower earlier search must not overwrite the latest one.
    let stale = false;
    void (async () => {
      let req = db
        .from("lab_visits")
        .select("id, lab_no, visit_date, created_at, patient_id, patient_name, age_years, age_months, age_days, sex, mobile, email, address, doctor_name, status, lab_visit_tests(test_name, status), lab_results(status), lab_invoices(id, total_inr)")
        .order("created_at", { ascending: false })
        .limit(query ? 300 : 60);
      const s = query.replace(/[,()"\\%*:]/g, " ").trim();
      if (s) req = req.or(`patient_name.ilike.%${s}%,mobile.ilike.%${s.replace(/\D/g, "") || s}%,lab_no.ilike.%${s}%`);
      const res = await req;
      if (stale) return;
      if (res.error) {
        setError(explain(res.error, "Couldn't search patients."));
        setVisits([]);
        return;
      }
      const rows = (res.data ?? []) as unknown as Visit[];
      // A scanned lab number goes straight to that visit.
      if (/^\d{6}-\d{3,}$/.test(s)) {
        const hit = rows.find((r) => r.lab_no === s);
        if (hit) {
          router.push(`/admin/lab/visit/?id=${hit.id}`);
          return;
        }
      }
      setVisits(rows);
      setError("");
      const ids = rows.flatMap((r) => (Array.isArray(r.lab_invoices) ? r.lab_invoices : r.lab_invoices ? [r.lab_invoices] : [])).map((i) => i.id);
      if (ids.length) {
        const b = await db.from("lab_invoice_balances").select("invoice_id, balance_inr").in("invoice_id", ids);
        if (!stale) setBalances(Object.fromEntries(((b.data ?? []) as Array<{ invoice_id: string; balance_inr: number }>).map((x) => [x.invoice_id, Number(x.balance_inr)])));
      }
    })();
    return () => {
      stale = true;
    };
  }, [query, router, reload]);

  const people = useMemo(() => {
    const m = new Map<string, Person>();
    for (const v of visits ?? []) {
      const k = personKey(v);
      const p = m.get(k) ?? { key: k, name: v.patient_name, mobile: v.mobile, visits: [] };
      p.visits.push(v);
      m.set(k, p);
    }
    return [...m.values()];
  }, [visits]);

  const person = people.find((p) => p.key === selected) ?? (people.length === 1 ? people[0] : null);
  const latest = person?.visits[0];
  const balanceOf = (v: Visit) => {
    const inv = Array.isArray(v.lab_invoices) ? v.lab_invoices[0] : v.lab_invoices;
    return inv ? (balances[inv.id] ?? 0) : 0;
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-fg">Patients</h1>
          <p className="mt-1 text-sm text-fg-subtle">Find any patient, see every visit, enter results or start a new report.</p>
        </div>
        <Button href="/admin/lab/register" size="sm" icon={<Plus />}>
          New patient
        </Button>
      </div>

      <div className="relative">
        <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-fg-subtle" aria-hidden="true" />
        <input
          type="search"
          value={q}
          autoFocus
          onChange={(e) => {
            setQ(e.target.value);
            setSelected(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && /^\d{6}-\d{3,}$/.test(q.trim())) {
              const hit = visits?.find((v) => v.lab_no === q.trim());
              if (hit) router.push(`/admin/lab/visit/?id=${hit.id}`);
            }
          }}
          aria-label="Search patients"
          placeholder="Search by name, mobile or lab number"
          className="h-14 w-full rounded-xl border border-line-input bg-surface pl-12 pr-4 text-base text-fg shadow-xs outline-none placeholder:text-fg-subtle focus:border-focus focus:shadow-focus"
        />
      </div>

      {error ? <Alert tone="danger">{error}</Alert> : null}

      {!visits ? (
        <Skeleton className="h-72 w-full" />
      ) : people.length === 0 ? (
        <Card padded={false}>
          <EmptyState
            icon={<UserRound />}
            title={query ? "No patient found" : "No patients yet"}
            description={query ? "Check the spelling or try the mobile number. New patients are added when you register them." : "Patients appear here after their first registration."}
            action={<Button href="/admin/lab/register" icon={<Plus />}>Register a patient</Button>}
          />
        </Card>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
          <Card padded={false} className="overflow-hidden lg:self-start">
            <p className="border-b border-line px-4 py-2.5 text-xs font-medium text-fg-subtle">{query ? `${people.length} match${people.length === 1 ? "" : "es"}` : "Recent patients"}</p>
            <ul className="max-h-[32rem] divide-y divide-line overflow-auto">
              {people.map((p) => {
                const v = p.visits[0];
                const active = person?.key === p.key;
                return (
                  <li key={p.key}>
                    <button type="button" onClick={() => setSelected(p.key)} className={`flex w-full flex-col items-start px-4 py-3 text-left transition-colors ${active ? "bg-teal-50" : "hover:bg-surface-muted"}`}>
                      <span className="font-medium text-fg">{p.name}</span>
                      <span className="text-xs text-fg-subtle">
                        {formatAge(v.age_years, v.age_months, v.age_days)} · {v.sex}
                        {p.mobile ? ` · ${p.mobile}` : ""}
                      </span>
                      <span className="text-xs text-fg-subtle">
                        {p.visits.length} visit{p.visits.length === 1 ? "" : "s"} · last {day(v.visit_date)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </Card>

          {person && latest ? (
            <div className="flex min-w-0 flex-col gap-4">
              <Card>
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <h2 className="text-xl font-semibold text-fg">{person.name}</h2>
                    <p className="mt-1 text-sm text-fg-muted">
                      {formatAge(latest.age_years, latest.age_months, latest.age_days)} · {latest.sex}
                      {latest.mobile ? ` · ${latest.mobile}` : ""}
                      {latest.email ? ` · ${latest.email}` : ""}
                    </p>
                    {latest.address ? <p className="text-sm text-fg-subtle">{latest.address}</p> : null}
                    {latest.doctor_name ? <p className="text-sm text-fg-subtle">Usually referred by {latest.doctor_name}</p> : null}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button href={`/admin/lab/register/?from=${latest.id}`} size="sm" icon={<Plus />}>
                      New report
                    </Button>
                    <Button size="sm" variant="secondary" icon={<Pencil />} onClick={() => setEditing(true)}>
                      Edit details
                    </Button>
                    {latest.mobile ? (
                      <>
                        <Button href={`tel:+91${latest.mobile}`} size="sm" variant="secondary" icon={<Phone />} aria-label={`Call ${person.name}`} />
                        <Button href={whatsappLink(latest.mobile) ?? undefined} size="sm" variant="secondary" icon={<MessageCircle />} aria-label={`WhatsApp ${person.name}`} />
                      </>
                    ) : null}
                  </div>
                </div>
              </Card>

              {editing ? (
                <EditPatientDrawer
                  person={person}
                  onClose={() => setEditing(false)}
                  onSaved={(name, key) => {
                    setEditing(false);
                    setQ(name);
                    setSelected(key);
                    setReload((n) => n + 1);
                  }}
                />
              ) : null}
              <Card padded={false} className="overflow-hidden">
                <h3 className="border-b border-line px-5 py-3 font-semibold text-fg">Visits and reports</h3>
                <ul className="divide-y divide-line">
                  {person.visits.map((v) => {
                    const st = STAGE[stage(v)];
                    const bal = balanceOf(v);
                    return (
                      <li key={v.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0">
                          <p className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-semibold text-fg">{v.lab_no}</span>
                            <Badge tone={st.tone} dot>
                              {st.label}
                            </Badge>
                            {bal > 0 ? <span className="text-xs font-semibold text-danger">Due {rupees(bal)}</span> : null}
                          </p>
                          <p className="mt-0.5 text-sm text-fg-muted">
                            {day(v.visit_date)} · {v.lab_visit_tests.filter((t) => t.status !== "cancelled").map((t) => t.test_name).join(", ")}
                          </p>
                        </div>
                        <Link
                          href={`/admin/lab/visit/?id=${v.id}`}
                          className={`inline-flex min-h-9 shrink-0 items-center gap-1.5 self-start rounded-md px-3.5 text-sm font-semibold sm:self-center ${stage(v) === "pending" || stage(v) === "verify" ? "bg-primary text-fg-inverse hover:bg-primary-hover" : "border border-line-strong text-fg hover:bg-surface-muted"}`}
                        >
                          <ClipboardList className="size-4" aria-hidden="true" />
                          {stage(v) === "pending" ? "Enter results" : stage(v) === "verify" ? "Review and verify" : "Open report"}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </Card>
            </div>
          ) : (
            <Card className="flex items-center justify-center text-center text-sm text-fg-muted lg:min-h-64">Choose a patient to see their visits and reports.</Card>
          )}
        </div>
      )}
    </div>
  );
}

/* ---------- Edit patient ---------- */

/**
 * Opens inline, under the patient's details. Corrects them on every one of their orders. Age is the age
 * at each visit, so it only changes on orders not yet released (and the
 * latest one). Released PDFs keep the old details until republished.
 */
function EditPatientDrawer({ person, onClose, onSaved }: { person: Person; onClose: () => void; onSaved: (name: string, key: string) => void }) {
  const { toast } = useFeedback();
  const latest = person.visits[0];
  const [f, setF] = useState({
    name: latest.patient_name,
    years: latest.age_years?.toString() ?? "",
    sex: latest.sex,
    mobile: latest.mobile ?? "",
    email: latest.email ?? "",
    address: latest.address ?? "",
  });
  const [err, setErr] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  const box = useRef<HTMLDivElement>(null);
  // Opens just below the patient's details; bring it into view and start on the name.
  useEffect(() => {
    box.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    document.getElementById("ep-name")?.focus();
  }, []);
  const released = person.visits.filter((v) => v.status === "published").length;
  const hasResults = person.visits.some((v) => v.lab_results.some((r) => r.status !== "pending"));

  const save = async () => {
    const e: Record<string, string> = {};
    if (f.name.trim().length < 2) e.name = "Enter the patient's name.";
    if (!f.years.trim() && latest.age_months == null && latest.age_days == null) e.years = "Enter the age in years.";
    else if (Number(f.years) > 130) e.years = "Check the age.";
    if (f.mobile.trim() && !isValidIndianMobile(f.mobile)) e.mobile = "Enter a 10-digit mobile, or leave it blank.";
    if (f.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) e.email = "Check the email.";
    setErr(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      const mobile = f.mobile.trim() ? normalizeIndianMobile(f.mobile) : null;
      const common = { patient_name: f.name.trim(), sex: f.sex, mobile, email: f.email.trim().toLowerCase() || null, address: f.address.trim() || null };
      const ids = person.visits.map((v) => v.id);
      const res = await db.from("lab_visits").update(common).in("id", ids);
      if (res.error) throw new Error(explain(res.error, "Couldn't save the details."));
      const ageChanged = f.years.trim() !== (latest.age_years?.toString() ?? "");
      if (ageChanged) {
        const ageIds = person.visits.filter((v, i) => i === 0 || (v.status !== "published" && v.status !== "cancelled")).map((v) => v.id);
        const age = await db.from("lab_visits").update({ age_years: f.years.trim() ? Number(f.years) : null, age_months: null, age_days: null }).in("id", ageIds);
        if (age.error) throw new Error(explain(age.error, "Couldn't save the age."));
      }
      if (latest.patient_id) {
        // Keep the linked patient record (online account register) in step.
        await db
          .from("patients")
          .update({ full_name: common.patient_name, mobile: mobile ?? undefined, normalized_mobile: mobile ?? undefined, email: common.email, gender: f.sex, age: f.years.trim() ? Number(f.years) : null })
          .eq("id", latest.patient_id);
      }
      toast({ tone: "success", title: "Patient details saved", description: `Updated on ${ids.length} order${ids.length === 1 ? "" : "s"}.` });
      onSaved(common.patient_name, latest.patient_id ?? `${mobile ?? "-"}|${common.patient_name.toLowerCase()}`);
    } catch (x) {
      toast({ tone: "danger", title: "Couldn't save", description: x instanceof Error ? x.message : undefined });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div ref={box} className="scroll-mt-24">
    <Card className="border-teal-200">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="font-semibold text-fg">Edit patient details</h3>
        <span className="text-xs text-fg-subtle">
          {person.visits.length} order{person.visits.length === 1 ? "" : "s"}
        </span>
      </div>
      <form
        className="mt-4 flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") onClose();
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
        <Field id="ep-name" label="Full name" required error={err.name}>
          <Input id="ep-name" value={f.name} onChange={(e) => set("name", e.target.value)} aria-invalid={err.name ? true : undefined} />
        </Field>
          <Field id="ep-age" label="Age (years)" required error={err.years}>
            <Input id="ep-age" inputMode="numeric" value={f.years} onChange={(e) => set("years", e.target.value.replace(/\D/g, "").slice(0, 3))} aria-invalid={err.years ? true : undefined} />
          </Field>
          <div>
            <p className="text-sm font-medium text-fg">
              Sex <span className="text-danger" aria-hidden="true">*</span>
            </p>
            <div className="mt-1.5">
              <Segmented
                label="Sex"
                value={f.sex}
                onChange={(v) => set("sex", v)}
                options={[
                  { value: "female", label: "Female" },
                  { value: "male", label: "Male" },
                  { value: "other", label: "Other" },
                ]}
              />
            </div>
          </div>
        <Field id="ep-mobile" label="Mobile" optional error={err.mobile}>
          <Input id="ep-mobile" inputMode="tel" value={f.mobile} onChange={(e) => set("mobile", e.target.value)} aria-invalid={err.mobile ? true : undefined} />
        </Field>
        <Field id="ep-email" label="Email" optional error={err.email}>
          <Input id="ep-email" type="email" value={f.email} onChange={(e) => set("email", e.target.value)} aria-invalid={err.email ? true : undefined} />
        </Field>
        <Field id="ep-address" label="Address" optional>
          <Input id="ep-address" value={f.address} onChange={(e) => set("address", e.target.value)} />
        </Field>
        </div>
        <Alert tone="info">
          Name, sex, mobile, email and address change on all {person.visits.length} order{person.visits.length === 1 ? "" : "s"}. Age changes on orders not yet released.
          {released ? ` ${released} released report${released === 1 ? " keeps its" : "s keep their"} printed details until published again.` : ""}
          {hasResults && f.sex !== latest.sex ? " Changing sex changes normal ranges: reopen entered results to recheck their flags." : ""}
        </Alert>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            Save details
          </Button>
        </div>
      </form>
    </Card>
    </div>
  );
}
