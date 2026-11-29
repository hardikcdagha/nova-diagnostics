"use client";

/**
 * Patients: search anyone by name, mobile or lab number across all history,
 * see every visit, and enter results or start a new report from one place.
 */

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ClipboardList, MessageCircle, Phone, Plus, Search, UserRound } from "lucide-react";
import { Alert, Badge, Button, Card, EmptyState, Skeleton } from "@/components/ds";
import { explain } from "@/lib/lab/api";
import { formatAge, rupees } from "@/lib/lab/logic";
import { staffSupabase as db } from "@/lib/supabase/staffClient";
import { whatsappLink } from "@/lib/staff";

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

  useEffect(() => {
    const t = window.setTimeout(() => setQuery(q.trim()), 250);
    return () => window.clearTimeout(t);
  }, [q]);

  useEffect(() => {
    void (async () => {
      let req = db
        .from("lab_visits")
        .select("id, lab_no, visit_date, created_at, patient_id, patient_name, age_years, age_months, age_days, sex, mobile, email, address, doctor_name, status, lab_visit_tests(test_name, status), lab_results(status), lab_invoices(id, total_inr)")
        .order("created_at", { ascending: false })
        .limit(query ? 300 : 60);
      const s = query.replace(/[,()"\\%*:]/g, " ").trim();
      if (s) req = req.or(`patient_name.ilike.%${s}%,mobile.ilike.%${s.replace(/\D/g, "") || s}%,lab_no.ilike.%${s}%`);
      const res = await req;
      if (res.error) {
        setError(explain(res.error, "Couldn't search patients."));
        setVisits([]);
        return;
      }
      const rows = (res.data ?? []) as unknown as Visit[];
      setVisits(rows);
      setError("");
      const ids = rows.flatMap((r) => (Array.isArray(r.lab_invoices) ? r.lab_invoices : r.lab_invoices ? [r.lab_invoices] : [])).map((i) => i.id);
      if (ids.length) {
        const b = await db.from("lab_invoice_balances").select("invoice_id, balance_inr").in("invoice_id", ids);
        setBalances(Object.fromEntries(((b.data ?? []) as Array<{ invoice_id: string; balance_inr: number }>).map((x) => [x.invoice_id, Number(x.balance_inr)])));
      }
    })();
  }, [query]);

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
                    {latest.mobile ? (
                      <>
                        <Button href={`tel:+91${latest.mobile}`} size="sm" variant="secondary" icon={<Phone />} aria-label={`Call ${person.name}`} />
                        <Button href={whatsappLink(latest.mobile) ?? undefined} size="sm" variant="secondary" icon={<MessageCircle />} aria-label={`WhatsApp ${person.name}`} />
                      </>
                    ) : null}
                  </div>
                </div>
              </Card>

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
