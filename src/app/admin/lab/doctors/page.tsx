"use client";

/**
 * Referring doctors (admins): the doctors who refer patients to Nova and
 * their details only: contact, active or not, their usual cut % and any
 * different cut on particular tests (set in the doctor drawer). Money, i.e.
 * orders, cuts worked out, payments and what's owed, is on Doctor statements.
 *
 * /admin/lab/doctors/?doctor=<id> opens that doctor's details (linked from
 * Doctor statements when a doctor has no cut set).
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { Plus, Search, Stethoscope } from "lucide-react";
import { Alert, Badge, Button, Card, EmptyState, Skeleton, Table, TBody, TD, TH, THead, TR } from "@/components/ds";
import { DoctorDrawer } from "@/components/lab/DoctorDrawer";
import { explain, loadDoctorTestRates } from "@/lib/lab/api";
import type { DoctorTestPct } from "@/lib/lab/referral";
import type { LabDoctor } from "@/lib/lab/types";
import { staffSupabase as db } from "@/lib/supabase/staffClient";

export default function ReferringDoctorsPage() {
  const [doctors, setDoctors] = useState<LabDoctor[] | null>(null);
  const [ownCuts, setOwnCuts] = useState<Map<string, DoctorTestPct>>(new Map());
  const [ratesError, setRatesError] = useState(false);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [edit, setEdit] = useState<LabDoctor | "new" | null>(null);
  // ?doctor=<id> is only acted on after the first load.
  const firstLoad = useRef(true);

  const load = useCallback(async () => {
    const [d, own] = await Promise.all([db.from("lab_doctors").select("*").order("name"), loadDoctorTestRates()]);
    if (d.error) {
      setError(explain(d.error, "Couldn't load referring doctors."));
      setDoctors((x) => x ?? []);
      return;
    }
    const list = (d.data ?? []) as LabDoctor[];
    setError("");
    setDoctors(list);
    setOwnCuts(own.rates);
    setRatesError(own.status === "error");
    if (firstLoad.current) {
      firstLoad.current = false;
      const want = new URLSearchParams(window.location.search).get("doctor");
      const hit = want ? list.find((x) => x.id === want) : undefined;
      if (hit) setEdit(hit);
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  const s = q.trim().toLowerCase();
  const list = (doctors ?? [])
    .filter((d) => !s || [d.name, d.clinic, d.mobile, d.email, d.qualification].some((v) => v?.toLowerCase().includes(s)))
    .sort((a, b) => Number(b.is_active) - Number(a.is_active) || a.name.localeCompare(b.name));
  const active = (doctors ?? []).filter((d) => d.is_active).length;
  const inactive = (doctors ?? []).length - active;
  const noPct = (doctors ?? []).filter((d) => d.is_active && d.referral_pct == null);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-fg">Referring doctors</h1>
          <p className="mt-1 text-sm text-fg-subtle">
            Doctors who send patients to Nova, their contact details and their cut.
            {doctors ? ` ${active} active${inactive ? `, ${inactive} inactive` : ""}.` : ""} Click a doctor to change their details or cut. Orders, cuts and payments are on Doctor statements.
          </p>
        </div>
        <Button size="sm" icon={<Plus />} onClick={() => setEdit("new")} disabled={!doctors}>
          New doctor
        </Button>
      </div>

      {error ? <Alert tone="danger">{error}</Alert> : null}
      {ratesError ? (
        <Alert tone="danger" title="Doctors' test cuts didn't load">
          The &quot;tests different&quot; notes below may be missing. Reload the page to try again.
        </Alert>
      ) : null}
      {noPct.length ? (
        <Alert tone="warning" title="Set a usual % for each doctor">
          {noPct.map((d) => d.name).join(", ")} {noPct.length === 1 ? "has" : "have"} no Referral %, so only tests with their own % (like Dengue NS1) count towards their cut. Click the doctor to set it once; every order is then worked out for you.
        </Alert>
      ) : null}

      <div className="relative sm:w-72">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" aria-hidden="true" />
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label="Search doctors"
          placeholder="Search name, clinic, mobile or email"
          className="h-10 w-full rounded-md border border-line-input bg-surface pl-9 pr-3 text-sm text-fg shadow-xs outline-none placeholder:text-fg-subtle focus:border-focus focus:shadow-focus"
        />
      </div>

      <Card padded={false} className="overflow-hidden">
        {!doctors ? (
          <div className="p-6">
            <Skeleton className="h-40 w-full" />
          </div>
        ) : doctors.length === 0 ? (
          <EmptyState
            icon={<Stethoscope />}
            title="No referring doctors yet"
            description="Add the doctors who send patients. They appear in Referred by on New order, on reports and on Doctor statements."
            action={
              <Button icon={<Plus />} onClick={() => setEdit("new")}>
                Add the first doctor
              </Button>
            }
          />
        ) : list.length === 0 ? (
          <p className="px-4 py-6 text-sm text-fg-subtle">No doctor matches “{q}”.</p>
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>Doctor</TH>
                <TH>Mobile</TH>
                <TH>Email</TH>
                <TH className="text-right">Usual %</TH>
              </tr>
            </THead>
            <TBody>
              {list.map((d) => {
                const different = ownCuts.get(d.id)?.size ?? 0;
                return (
                  <TR key={d.id} interactive onClick={() => setEdit(d)}>
                    <TD>
                      <span className="font-medium text-fg">{d.name}</span>
                      {d.qualification ? <span className="text-fg-subtle">, {d.qualification}</span> : null}
                      {!d.is_active ? <Badge className="ml-2">Inactive</Badge> : null}
                      {d.clinic ? <span className="block text-xs text-fg-subtle">{d.clinic}</span> : null}
                    </TD>
                    <TD className="text-sm text-fg-muted">{d.mobile ?? ""}</TD>
                    <TD className="text-sm text-fg-muted">{d.email ?? ""}</TD>
                    <TD className="text-right tabular">
                      {d.referral_pct != null ? `${Number(d.referral_pct)}%` : <Badge tone="warning">Not set</Badge>}
                      {different ? <span className="block text-xs font-normal text-fg-subtle">+ {different} test{different === 1 ? "" : "s"} different</span> : null}
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
      </Card>

      {edit ? <DoctorDrawer value={edit} onClose={() => setEdit(null)} onSaved={load} /> : null}
    </div>
  );
}
