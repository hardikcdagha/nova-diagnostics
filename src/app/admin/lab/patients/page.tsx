"use client";

/**
 * Patients: search anyone by name, mobile or lab number across all history,
 * see every visit, and enter results or start a new report from one place.
 */

import { istDay } from "@/lib/format";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";

import { ClipboardList, FileText, MessageCircle, Pencil, Phone, Plus, Search, Trash2, UserRound } from "lucide-react";
import { Alert, Badge, Button, Card, EmptyState, Field, Input, Segmented, Skeleton, useFeedback } from "@/components/ds";
import { explain, removeReportFiles } from "@/lib/lab/api";
import { findByLabNo, isFullLabNo, matchesLabNo, mayBeLabNo } from "@/lib/lab/labNo";
import { formatAge, rupees } from "@/lib/lab/logic";
import { staffSupabase as db } from "@/lib/supabase/staffClient";
import { todayIST, whatsappLink } from "@/lib/staff";
import { useStaff } from "@/components/admin/AdminLayoutShell";
import { isValidIndianMobile, normalizeIndianMobile } from "@/lib/utils";
import { CURRENT_CHART, REPORT_COLUMNS, currentContact, patientRecordKey, countText, duplicatesProfile, portalKey, portalHref, foldNoMobile, loadOtherSources, mobile10, personKey, properName, yearsFromDob, type PatientRecord, type UploadedReport } from "@/lib/lab/people";
import { ProfileCode } from "@/components/admin/ProfileCode";
import { openPage } from "@/lib/lab/openPage";

type Visit = {
  current_chart?: PatientRecord | null;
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
  date_of_birth?: string | null;
  doctor_name: string | null;
  status: string;
  lab_visit_tests: Array<{ test_name: string; status: string }>;
  lab_results: Array<{ status: string }>;
  lab_invoices: Array<{ id: string; total_inr: number }> | { id: string; total_inr: number } | null;
};
/** One patient, from Nova Lab orders, uploaded reports and patient records. */
type Person = {
  key: string;
  name: string;
  mobile: string | null;
  email: string | null;
  age: string;
  sex: string;
  address: string | null;
  dob: string | null;
  doctor: string | null;
  visits: Visit[];
  reports: UploadedReport[];
  record: PatientRecord | null;
  online?: PatientRecord;
  last: string;
};

function verificationSource(person:Person) {
  const visit=person.visits.find(v=>v.status!=="cancelled"&&personKey(v.patient_name,v.mobile)===person.key);
  if (visit) return {kind:"visit" as const, id:visit.id,name:visit.patient_name,email:visit.email};
  const record=person.record;
  if(record&&patientRecordKey(record)===person.key) return {kind:"record" as const,id:record.id,name:record.full_name,email:record.email};
  const report=person.reports.find(r=>r.status==="ready"&&personKey(r.patient_name,r.patient_mobile)===person.key);
  return report && {kind:"report" as const,id:report.id,name:report.patient_name,email:report.patient_email};
}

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
const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export default function PatientsPage() {
  const { canEdit } = useStaff();
  const { toast, confirm } = useFeedback();
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [visits, setVisits] = useState<Visit[] | null>(null);
  const [reports, setReports] = useState<UploadedReport[]>([]);
  const [records, setRecords] = useState<PatientRecord[]>([]);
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
      const columns =
        `id, lab_no, visit_date, created_at, patient_id, ${CURRENT_CHART}, patient_name, age_years, age_months, age_days, sex, mobile, email, address, date_of_birth, doctor_name, status, lab_visit_tests(test_name, status), lab_results(status), lab_invoices(id, total_inr)`;
      const s = query.replace(/[,()"\\%*:]/g, " ").trim();
      let req = db.from("lab_visits").select(columns).order("created_at", { ascending: false }).limit(s ? 300 : 60);
      // One to three digits can only be a lab number; more could also be part of a mobile.
      const numberOnly = /^\d{1,3}$/.test(s);
      const digits = s.replace(/\D/g, "");
      if (s) req = req.or(numberOnly ? `lab_no.eq.${s}` : `patient_name.ilike.%${s}%,mobile.ilike.%${digits.length >= 4 ? digits : s}%,lab_no.ilike.%${s}%`);
      // Reports uploaded before Nova Lab and patient records come in alongside the orders.
      const [res, other, byNumber] = await Promise.all([
        req,
        numberOnly ? { reports: [] as UploadedReport[], records: [] as PatientRecord[] } : loadOtherSources(s, s ? { reports: 300, records: 100 } : { reports: 120, records: 60 }),
        findByLabNo<Visit>(s, columns),
      ]);
      if (stale) return;
      if (res.error) {
        setError(explain(res.error, "Couldn't search patients."));
        setVisits([]);
        return;
      }
      const known = new Set(byNumber.map((r) => r.id));
      const rows = [...byNumber, ...((res.data ?? []) as unknown as Visit[]).filter((r) => !known.has(r.id))].sort((a, b) => b.created_at.localeCompare(a.created_at));
      // A scanned lab number goes straight to that visit.
      if (isFullLabNo(s)) {
        const hit = rows.find((r) => r.lab_no === s.toUpperCase());
        if (hit) {
          openPage(`/admin/lab/visit/?id=${hit.id}`);
          return;
        }
      }
      // Searching the current number should also show this patient's earlier visits.
      const changed = digits.length >= 4 ? other.records.filter(r=>r.family_mobile_changed_at).map(r=>r.id) : [];
      if (changed.length) {
        const [past, uploaded] = await Promise.all([
          db.from("lab_visits").select(columns).in("patient_id",changed).order("created_at",{ascending:false}).limit(300),
          db.from("reports").select(`${REPORT_COLUMNS}, patient_sex, patient_dob, patient_address, patient_age`).in("patient_id",changed).order("created_at",{ascending:false}).limit(300)
        ]);
        if (stale) return;
        for(const v of (past.data??[]) as unknown as Visit[]) {
          if(currentContact(v.current_chart,v.patient_id,v.patient_name,v.mobile,v.date_of_birth,v.sex).record && !rows.some(r=>r.id===v.id)) rows.push(v);
        }
        rows.sort((a,b)=>b.created_at.localeCompare(a.created_at));
        for(const r of (uploaded.data??[]) as unknown as UploadedReport[]) {
          if(currentContact(r.current_chart,r.patient_id,r.patient_name,r.patient_mobile,r.patient_dob,r.patient_sex).record && !other.reports.some(x=>x.id===r.id)) other.reports.push(r);
        }
      }
      setVisits(rows);
      setReports(other.reports);
      setRecords(other.records);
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
  }, [query, reload]);

  const people = useMemo(() => {
    const m = new Map<string, Person>();
    const blank = (key: string, name: string, mobile: string | null): Person => ({ key, name, mobile, email: null, age: "", sex: "", address: null, dob: null, doctor: null, visits: [], reports: [], record: null, last: "" });
    for (const v of visits ?? []) {
      const {key:k, mobile, record} = currentContact(v.current_chart,v.patient_id,v.patient_name,v.mobile,v.date_of_birth,v.sex);
      const p = m.get(k) ?? blank(k, v.patient_name, mobile);
      p.record ??= record;
      if (!p.visits.length) Object.assign(p, { email: v.email, age: formatAge(v.age_years, v.age_months, v.age_days), sex: v.sex, address: v.address, doctor: v.doctor_name, last: v.visit_date });
      p.dob ??= v.date_of_birth ?? null;
      p.visits.push(v);
      m.set(k, p);
    }
    const recById = new Map(records.filter(r=>!r.online).map((r) => [r.id, r]));
    for (const r of reports) {
      const {key:k, mobile, record} = currentContact(r.current_chart,r.patient_id,r.patient_name,r.patient_mobile,r.patient_dob,r.patient_sex);
      const p = m.get(k) ?? blank(k, r.patient_name, mobile);
      p.record ??= record;
      const date = r.report_date ?? istDay(r.created_at);
      if (date > p.last) p.last = date;
      p.email ??= r.patient_email;
      p.dob ??= r.patient_dob ?? null;
      p.address ??= r.patient_address ?? null;
      // A report can be filed under a relative's record (shared family mobile); only use the record if it is this person's.
      const linked = r.patient_id ? recById.get(r.patient_id) : undefined;
      if (!p.record && linked && patientRecordKey(linked) === k) p.record = linked;
      p.reports.push(r);
      m.set(k, p);
    }
    for (const rec of records) {
      if (rec.online) {
        if (visits?.some(v=>duplicatesProfile(rec,v.patient_name,v.mobile,v.email,v.date_of_birth,v.sex,v.address,v.age_years))) continue;
        const key = portalKey(rec.id);
        m.set(key,{...blank(key,rec.full_name,rec.mobile), online:rec, dob:rec.date_of_birth, email:rec.email,
          sex:rec.gender??"", age:rec.age==null?"":rec.age+" Y",address:rec.address??null,last:istDay(rec.created_at)});
        continue;
      }
      const k = patientRecordKey(rec);
      const p = m.get(k) ?? blank(k, rec.full_name, rec.mobile);
      p.record ??= rec;
      p.email ??= rec.email;
      p.dob ??= rec.date_of_birth;
      if (!p.last) p.last = istDay(rec.created_at);
      m.set(k, p);
    }
    foldNoMobile(m, (into, from) => {
      into.visits.push(...from.visits);
      into.reports.push(...from.reports);
      into.record ??= from.record;
      into.email ??= from.email;
      if (from.last > into.last) into.last = from.last;
    });
    for (const p of m.values()) {
      p.reports.sort((a, b) => (b.report_date ?? b.created_at).localeCompare(a.report_date ?? a.created_at));
      // Gender: Nova Lab order first, then the person's own record, then their reports.
      if (!p.visits.length && !p.sex) p.sex = p.record?.gender ?? p.reports.find((r) => r.patient_sex)?.patient_sex ?? "";
      if (!p.visits.length && !p.age) {
        const a = p.record?.age ?? p.reports.find((r) => r.patient_age != null)?.patient_age ?? null;
        if (a != null) p.age = `${a} Y`;
      }
      if (!p.visits.length && p.record) {
        if (p.record.age != null) p.age = `${p.record.age} Y`;
        p.sex = p.record.gender ?? p.reports.find((r) => r.patient_sex)?.patient_sex ?? "";
      }
    }
    // Whoever has the lab number typed comes first, then the most recent.
    const wanted = (p: Person) => Number(p.visits.some((v) => matchesLabNo(v.lab_no, query)));
    return [...m.values()].sort((a, b) => wanted(b) - wanted(a) || b.last.localeCompare(a.last));
  }, [visits, reports, records, query]);

  const byLabNo = people.filter((p) => p.visits.some((v) => matchesLabNo(v.lab_no, query)));
  const person = people.find((p) => p.key === selected) ?? (byLabNo.length === 1 ? byLabNo[0] : people.length === 1 ? people[0] : null);
  const source = person && verificationSource(person);
  // Any staff member. Nova Lab orders hold bills and payments, so a patient with orders can't be deleted.
  const deletePerson = async (p: Person) => {
    if (p.visits.length) {
      toast({ tone: "warning", title: "This patient has Nova Lab orders", description: `${p.visits.length} order${p.visits.length === 1 ? "" : "s"} with bills can't be deleted. Cancel an order from its page instead.` });
      return;
    }
    const ok = await confirm({
      title: `Delete ${p.name}?`,
      description: `${p.reports.length ? `Permanently deletes ${p.reports.length} report${p.reports.length === 1 ? "" : "s"} (the PDF${p.reports.length === 1 ? "" : "s"} and patient links stop working)` : "Permanently deletes this patient"}${p.record ? " and their patient record" : ""}. This can't be undone.`,
      confirmLabel: "Delete permanently",
      tone: "danger",
    });
    if (!ok) return;
    try {
      if (p.reports.length) {
        const del = await db.from("reports").delete().in("id", p.reports.map((r) => r.id));
        if (del.error) throw new Error(/admin/i.test(del.error.message) ? "You don't have access to delete patients. Sign in again." : explain(del.error, "Couldn't delete the reports."));
        const files = p.reports.map((r) => r.file_path).filter((f): f is string => Boolean(f));
        if (files.length) await removeReportFiles(files);
      }
      if (p.record) {
        // Keep the record if anything else (another person's report, an order) still points at it.
        const [others, orders] = await Promise.all([
          db.from("reports").select("id", { count: "exact", head: true }).eq("patient_id", p.record.id),
          db.from("lab_visits").select("id", { count: "exact", head: true }).eq("patient_id", p.record.id),
        ]);
        if (!others.count && !orders.count) {
          const rec = await db.from("patients").delete().eq("id", p.record.id);
          if (rec.error) throw new Error(/admin/i.test(rec.error.message) ? "You don't have access to delete patients. Sign in again." : explain(rec.error, "Couldn't delete the patient record."));
        }
      }
      toast({ tone: "success", title: `${p.name} deleted` });
      setSelected(null);
      setReload((n) => n + 1);
    } catch (e) {
      toast({ tone: "danger", title: "Not deleted", description: e instanceof Error ? e.message : undefined });
      setReload((n) => n + 1);
    }
  };

  const orderHref = (p: Person) =>
    p.online ? portalHref(p.online.id, "patients") : p.visits[0] ? `/admin/lab/register/?from=${p.visits[0].id}` : p.record ? `/admin/lab/register/?patient=${p.record.id}` : `/admin/lab/register/?${new URLSearchParams({ name: p.name, ...(mobile10(p.mobile) ? { mobile: mobile10(p.mobile)! } : {}) })}`;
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
            if (e.key !== "Enter" || !mayBeLabNo(q)) return;
            const typed = q.trim();
            void findByLabNo<{ id: string }>(typed, "id", 2).then((hits) => {
              if (hits.length === 1) openPage(`/admin/lab/visit/?id=${hits[0].id}`);
            });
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
                const active = person?.key === p.key;
                const found = p.visits.find((v) => matchesLabNo(v.lab_no, query));
                return (
                  <li key={p.key}>
                    <button type="button" onClick={() => setSelected(p.key)} className={`flex w-full flex-col items-start px-4 py-3 text-left transition-colors ${active ? "bg-teal-50" : "hover:bg-surface-muted"}`}>
                      <span className="font-medium text-fg">{p.name}</span>
                      {found ? <span className="font-mono text-xs font-semibold text-fg">{found.lab_no}</span> : null}
                      <span className="text-xs text-fg-subtle">{[p.age, p.sex, p.mobile].filter(Boolean).join(" · ") || "No details yet"}</span>
                      <span className="text-xs text-fg-subtle">
                        {p.online ? "Online profile" : countText(p.visits.length, p.reports.length)}
                        {p.last && !p.online ? ` · last ${day(p.last)}` : ""}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </Card>

          {person ? (
            <div className="flex min-w-0 flex-col gap-4">
              <Card>
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    {person.online && <Badge tone="accent">Online profile</Badge>}
                    <h2 className="text-xl font-semibold text-fg">{person.name}</h2>
                    <p className="mt-1 text-sm text-fg-muted">{[person.age, person.sex, person.mobile, person.email].filter(Boolean).join(" · ") || "No details yet"}</p>
                    {person.dob ? <p className="text-sm text-fg-subtle">Born {day(person.dob)}</p> : null}
                    {person.address ? <p className="text-sm text-fg-subtle">{person.address}</p> : null}
                    {person.doctor ? <p className="text-sm text-fg-subtle">Usually referred by {person.doctor}</p> : null}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button href={orderHref(person)} size="sm" icon={<Plus />}>
                      New report
                    </Button>
                    {!person.online && <Button size="sm" variant="secondary" icon={<Pencil />} onClick={() => setEditing(true)}>
                      Edit details
                    </Button>}
                    {canEdit && !person.online ? (
                      <Button size="sm" variant="secondary" icon={<Trash2 />} onClick={() => void deletePerson(person)} className="border-danger/40 text-danger hover:bg-danger-soft hover:text-danger">
                        Delete
                      </Button>
                    ) : null}
                    {mobile10(person.mobile) ? (
                      <>
                        <Button href={`tel:+91${mobile10(person.mobile)}`} size="sm" variant="secondary" icon={<Phone />} aria-label={`Call ${person.name}`} />
                        <Button href={whatsappLink(mobile10(person.mobile)!) ?? undefined} size="sm" variant="secondary" icon={<MessageCircle />} aria-label={`WhatsApp ${person.name}`} />
                      </>
                    ) : null}
                  </div>
                </div>
                {canEdit && !editing && source && (
                  <ProfileCode key={source.id} source={source} />
                )}
              </Card>

              {editing && !person.online ? (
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
                  {person.reports.map((r) => (
                    <li key={r.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-sm font-semibold text-fg">{r.report_number}</span>
                          <Badge tone={r.status === "revoked" ? "neutral" : "success"} dot>
                            {r.status === "revoked" ? "Link revoked" : "Report given"}
                          </Badge>
                        </p>
                        <p className="mt-0.5 text-sm text-fg-muted">
                          {r.report_date ? day(r.report_date) : day(istDay(r.created_at))} · {r.test_name || "Report"}
                        </p>
                      </div>
                      <Link
                        href={`/admin/reports/?id=${r.id}`}
                        className="inline-flex min-h-9 shrink-0 items-center gap-1.5 self-start rounded-md border border-line-strong px-3.5 text-sm font-semibold text-fg hover:bg-surface-muted sm:self-center"
                      >
                        <FileText className="size-4" aria-hidden="true" />
                        Open report
                      </Link>
                    </li>
                  ))}
                  {!person.visits.length && !person.reports.length ? <li className="px-5 py-4 text-sm text-fg-subtle">No reports yet. Start one with New report.</li> : null}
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
  const latest = person.visits[0] as Visit | undefined;
  const startYears = latest ? (latest.age_years?.toString() ?? "") : (person.record?.age?.toString() ?? "");
  const [f, setF] = useState({
    name: latest?.patient_name ?? person.name,
    years: startYears,
    sex: person.sex || "",
    mobile: mobile10(person.mobile) ?? "",
    email: person.email ?? "",
    address: person.address ?? "",
    dob: person.dob ?? "",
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
    if (f.years.trim() && Number(f.years) > 130) e.years = "Check the age.";
    if (f.dob && yearsFromDob(f.dob) == null) e.dob = "Check the date of birth, or leave it blank.";
    if (f.mobile.trim() && !isValidIndianMobile(f.mobile)) e.mobile = "Enter a 10-digit mobile, or leave it blank.";
    if (f.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) e.email = "Check the email.";
    setErr(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      const mobile = f.mobile.trim() ? normalizeIndianMobile(f.mobile) : null;
      const common = { patient_name: properName(f.name), sex: f.sex, mobile, email: f.email.trim().toLowerCase() || null, address: f.address.trim() || null };
      const dob = f.dob || null;
      const unsaved: string[] = [];
      const ids = person.visits.map((v) => v.id);
      if (ids.length) {
        const res = await db.from("lab_visits").update({ ...common, sex: f.sex || latest!.sex, date_of_birth: dob }).in("id", ids);
        if (res.error) throw new Error(explain(res.error, "Couldn't save the details."));
      }
      // Uploaded reports carry the name, mobile and email they were given under.
      if (person.reports.length) {
        const rep = await db
          .from("reports")
          .update({ patient_name: common.patient_name, patient_email: common.email, ...(mobile ? { patient_mobile: mobile } : {}) })
          .in("id", person.reports.map((r) => r.id));
        if (rep.error) throw new Error(explain(rep.error, "Couldn't update the uploaded reports."));
        // Gender, birthdate and address live on each report too (a report may be filed under a
        // relative's record). These fields exist once their migrations are applied.
        const repIds = person.reports.map((r) => r.id);
        const details = await db
          .from("reports")
          .update({ patient_sex: f.sex || null, patient_dob: dob, patient_address: common.address, patient_age: f.years.trim() ? Number(f.years) : null })
          .in("id", repIds);
        if (details.error) {
          const sexOnly = f.sex ? await db.from("reports").update({ patient_sex: f.sex }).in("id", repIds) : null;
          // Say exactly what couldn't be kept, instead of claiming everything saved.
          const ownRecord = person.record?.id ?? latest?.patient_id ?? null;
          if (!ids.length) {
            if (common.address) unsaved.push("address");
            if (!ownRecord) {
              if (f.years.trim()) unsaved.push("age");
              if (dob) unsaved.push("date of birth");
              if (f.sex && (!sexOnly || sexOnly.error)) unsaved.push("sex");
            }
          }
        }
      }
      const ageChanged = f.years.trim() !== startYears;
      if (ageChanged && ids.length) {
        const ageIds = person.visits.filter((v, i) => i === 0 || (v.status !== "published" && v.status !== "cancelled")).map((v) => v.id);
        const age = await db.from("lab_visits").update({ age_years: f.years.trim() ? Number(f.years) : null, age_months: null, age_days: null }).in("id", ageIds);
        if (age.error) throw new Error(explain(age.error, "Couldn't save the age."));
      }
      const recordId = person.record?.id ?? latest?.patient_id ?? null;
      if (recordId) {
        // Keep the patient record (online account register) in step.
        await db
          .from("patients")
          .update({ full_name: common.patient_name, mobile: mobile ?? undefined, normalized_mobile: mobile ?? undefined, email: common.email, gender: f.sex || null, age: f.years.trim() ? Number(f.years) : null, date_of_birth: dob })
          .eq("id", recordId);
      }
      const where = [ids.length ? `${ids.length} order${ids.length === 1 ? "" : "s"}` : "", person.reports.length ? `${person.reports.length} uploaded report${person.reports.length === 1 ? "" : "s"}` : ""].filter(Boolean).join(" and ");
      if (unsaved.length) {
        toast({
          tone: "warning",
          title: `Saved, except ${unsaved.join(", ")}`,
          description: "This patient's reports are filed under another person's record, and the database update that stores these on reports isn't applied yet.",
        });
      } else {
        toast({ tone: "success", title: "Patient details saved", description: where ? `Updated on ${where}.` : undefined });
      }
      onSaved(common.patient_name, person.record?.family_mobile_changed_at ? patientRecordKey(person.record) : personKey(common.patient_name, mobile));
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
        <span className="text-xs text-fg-subtle">{countText(person.visits.length, person.reports.length)}</span>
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
          <Field id="ep-dob" label="Date of birth" optional hint="Fills in the age." error={err.dob}>
            <Input
              id="ep-dob"
              type="date"
              min="1900-01-01"
              max={todayIST()}
              value={f.dob}
              onChange={(e) => {
                const dob = e.target.value;
                const y = dob ? yearsFromDob(dob) : null;
                setF((x) => ({ ...x, dob, ...(y != null ? { years: String(y) } : {}) }));
              }}
            />
          </Field>
          <Field id="ep-age" label="Age (years)" optional error={err.years}>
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
          {person.visits.length
            ? `Name, sex, mobile, email and address change on all ${person.visits.length} order${person.visits.length === 1 ? "" : "s"}${person.reports.length ? " and their uploaded reports" : ""}. Age changes on orders not yet released.`
            : `Name, mobile and email change on ${person.reports.length ? `their ${person.reports.length} uploaded report${person.reports.length === 1 ? "" : "s"} and ` : ""}their patient record.`}
          {released ? ` ${released} released report${released === 1 ? " keeps its" : "s keep their"} printed details until published again.` : ""}
          {hasResults && latest && f.sex !== latest.sex ? " Changing sex changes normal ranges: reopen entered results to recheck their flags." : ""}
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
