"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { CheckCircle2, ClipboardList, FlaskConical, Printer, Search, UserPlus, X } from "lucide-react";
import { Alert, Badge, Button, Card, Checkbox, EmptyState, Field, Input, Segmented, Select, Skeleton, Textarea, describedBy, useFeedback } from "@/components/ds";
import { loadMaster, registerVisit, saveDoctor, type Master, type RegisterInput } from "@/lib/lab/api";
import { rupees } from "@/lib/lab/logic";
import { PAYMENT_MODES, type LabTest, type PaymentMode } from "@/lib/lab/types";
import { staffSupabase } from "@/lib/supabase/staffClient";
import { isValidIndianMobile, normalizeIndianMobile } from "@/lib/utils";
import { siteConfig } from "@/config/site";
import { SampleLabelsButton } from "@/components/lab/SampleLabels";

type Sex = "female" | "male" | "other";
type Picked = { test: LabTest; price: number };
type Done = { visit_id: string; lab_no: string; bill_no: string; total: number; paid: number; mode: PaymentMode; snapshot: Snapshot; ageY: number | null; ageM: number | null; ageD: number | null };
type Snapshot = { name: string; age: string; sex: string; mobile: string; doctor: string; tests: Picked[]; subtotal: number; discount: number; billTo: string };
type Match = { source: "patient" | "visit"; id: string | null; name: string; age_years?: number | null; sex?: string | null; email?: string | null; address?: string | null };

const blank = { name: "", years: "", months: "", days: "", sex: "" as Sex | "", mobile: "", email: "", address: "", doctor: "", notes: "" };

export default function LabRegisterPage() {
  const { toast } = useFeedback();
  const [master, setMaster] = useState<Master | null>(null);
  const [loadError, setLoadError] = useState("");
  const [p, setP] = useState(blank);
  const [patientId, setPatientId] = useState<string | null>(null);
  const [matches, setMatches] = useState<Match[]>([]);
  const [centreId, setCentreId] = useState("");
  const [priceListId, setPriceListId] = useState("");
  const [source, setSource] = useState<"lab" | "home" | "outside">("lab");
  const [homeId, setHomeId] = useState<string | null>(null);
  const [priority, setPriority] = useState<"routine" | "urgent">("routine");
  const [collected, setCollected] = useState(true);
  const [picked, setPicked] = useState<Picked[]>([]);
  const [q, setQ] = useState("");
  const [discount, setDiscount] = useState("");
  const [discountNote, setDiscountNote] = useState("");
  const [billTo, setBillTo] = useState<"patient" | "account">("patient");
  const [account, setAccount] = useState("");
  const [payAmount, setPayAmount] = useState<string | null>(null);
  const [mode, setMode] = useState<PaymentMode>("cash");
  const [reference, setReference] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [done, setDone] = useState<Done | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void (async () => {
      try {
        const m = await loadMaster();
        setMaster(m);
        setPriceListId(m.priceLists.find((x) => x.is_default)?.id ?? m.priceLists[0]?.id ?? "");
      } catch (e) {
        setLoadError(e instanceof Error ? e.message : "Couldn't load the test master.");
      }
    })();
  }, []);

  // Repeat patient: /admin/lab/register/?from=<earlier visit id> fills in their details.
  useEffect(() => {
    const from = new URLSearchParams(window.location.search).get("from");
    if (!from) return;
    void (async () => {
      const { data } = await staffSupabase
        .from("lab_visits")
        .select("patient_id, patient_name, age_years, age_months, age_days, sex, mobile, email, address, doctor_name")
        .eq("id", from)
        .maybeSingle();
      if (!data) return;
      const v = data as Record<string, string | number | null>;
      setPatientId((v.patient_id as string) ?? null);
      setP((x) => ({
        ...x,
        name: String(v.patient_name ?? ""),
        years: v.age_years != null ? String(v.age_years) : "",
        months: v.age_months != null ? String(v.age_months) : "",
        days: v.age_days != null ? String(v.age_days) : "",
        sex: (["female", "male", "other"].includes(String(v.sex)) ? v.sex : "") as Sex | "",
        mobile: String(v.mobile ?? ""),
        email: String(v.email ?? ""),
        address: String(v.address ?? ""),
        doctor: String(v.doctor_name ?? "").split(",")[0],
      }));
    })();
  }, []);

  // Start from a home-collection booking: /admin/lab/register/?home=<id>
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("home");
    if (!id) return;
    void (async () => {
      const { data } = await staffSupabase.from("home_collection_requests").select("*").eq("id", id).maybeSingle();
      if (!data) return;
      const r = data as Record<string, unknown>;
      setHomeId(id);
      setSource("home");
      setP((x) => ({
        ...x,
        name: String(r.full_name ?? ""),
        mobile: String(r.mobile ?? ""),
        email: String(r.email ?? ""),
        address: String(r.confirmed_address ?? r.full_address ?? r.area_location ?? ""),
        years: r.patient_age != null ? String(r.patient_age) : x.years,
        sex: (["female", "male", "other"].includes(String(r.patient_sex)) ? r.patient_sex : x.sex) as Sex | "",
        notes: r.test_package_required ? `Booked: ${String(r.test_package_required)}` : x.notes,
      }));
    })();
  }, []);

  const priceFor = (t: LabTest, listId = priceListId) => {
    const custom = t.lab_test_prices?.find((x) => x.price_list_id === listId);
    return Number(custom ? custom.price_inr : t.price_inr);
  };

  // Changing the centre or price list re-prices what's already picked.
  const applyPriceList = (listId: string) => {
    setPriceListId(listId);
    setPicked((list) => list.map((x) => ({ ...x, price: priceFor(x.test, listId) })));
  };

  const results = useMemo(() => {
    if (!master) return [];
    const s = q.trim().toLowerCase();
    const pool = master.tests.filter((t) => t.is_active && !picked.some((x) => x.test.id === t.id));
    if (!s) return [];
    return pool
      .filter((t) => t.code.toLowerCase().startsWith(s) || t.name.toLowerCase().includes(s))
      .sort((a, b) => Number(b.code.toLowerCase() === s) - Number(a.code.toLowerCase() === s))
      .slice(0, 8);
  }, [master, q, picked]);

  const add = (t: LabTest) => {
    setPicked((list) => [...list, { test: t, price: priceFor(t) }]);
    setQ("");
    setErrors((e) => ({ ...e, tests: "" }));
    searchRef.current?.focus();
  };

  const subtotal = picked.reduce((s, x) => s + x.price, 0);
  const disc = Math.min(Math.max(Number(discount) || 0, 0), subtotal);
  const total = subtotal - disc;
  const paying = payAmount === null ? (billTo === "account" ? 0 : total) : Math.max(Number(payAmount) || 0, 0);
  const balance = total - paying;

  const lookup = async () => {
    const mobile = normalizeIndianMobile(p.mobile);
    if (!isValidIndianMobile(mobile)) {
      setErrors((e) => ({ ...e, mobile: "Enter a 10-digit mobile to look up." }));
      return;
    }
    const [pats, visits] = await Promise.all([
      staffSupabase.from("patients").select("id, full_name, age, gender, email").eq("mobile", mobile).limit(8),
      staffSupabase.from("lab_visits").select("patient_id, patient_name, age_years, sex, email, address, created_at").eq("mobile", mobile).order("created_at", { ascending: false }).limit(8),
    ]);
    const list: Match[] = [];
    for (const v of (visits.data ?? []) as Array<Record<string, unknown>>) {
      if (list.some((m) => m.name.toLowerCase() === String(v.patient_name).toLowerCase())) continue;
      list.push({ source: "visit", id: (v.patient_id as string) ?? null, name: String(v.patient_name), age_years: v.age_years as number, sex: v.sex as string, email: v.email as string, address: v.address as string });
    }
    for (const r of (pats.data ?? []) as Array<Record<string, unknown>>) {
      if (list.some((m) => m.name.toLowerCase() === String(r.full_name).toLowerCase())) continue;
      list.push({ source: "patient", id: r.id as string, name: String(r.full_name), age_years: r.age as number, sex: r.gender as string, email: r.email as string });
    }
    setMatches(list);
    if (!list.length) toast({ tone: "info", title: "New patient", description: "No earlier records for this mobile." });
  };

  const pickMatch = (m: Match) => {
    setPatientId(m.id);
    setP((x) => ({
      ...x,
      name: m.name,
      years: m.age_years != null ? String(m.age_years) : x.years,
      sex: (["female", "male", "other"].includes(String(m.sex)) ? m.sex : x.sex) as Sex | "",
      email: m.email ?? x.email,
      address: m.address ?? x.address,
    }));
    setMatches([]);
  };

  const doctorMatch = master?.doctors.find((d) => d.is_active && d.name.toLowerCase() === p.doctor.trim().toLowerCase()) ?? null;

  const addDoctor = async () => {
    if (!p.doctor.trim()) return;
    try {
      const d = await saveDoctor({ name: p.doctor.trim() });
      setMaster((m) => (m ? { ...m, doctors: [...m.doctors, d] } : m));
      toast({ tone: "success", title: "Doctor added", description: d.name });
    } catch (e) {
      toast({ tone: "danger", title: "Couldn't add the doctor", description: e instanceof Error ? e.message : undefined });
    }
  };

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const found: Record<string, string> = {};
    if (p.name.trim().length < 2) found.name = "Enter the patient's name.";
    if (!p.years && !p.months && !p.days) found.age = "Enter the age.";
    if (Number(p.years) > 130 || Number(p.months) > 11 || Number(p.days) > 31) found.age = "Check the age.";
    if (!p.sex) found.sex = "Choose the sex. Normal ranges depend on it.";
    if (p.mobile && !isValidIndianMobile(p.mobile)) found.mobile = "Enter a 10-digit mobile, or leave it blank.";
    if (p.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email.trim())) found.email = "Check the email.";
    if (!picked.length) found.tests = "Add at least one test.";
    if (billTo === "account" && !account.trim()) found.account = "Enter the company or panel name.";
    if (paying > total) found.pay = "Payment is more than the bill.";
    setErrors(found);
    const first = Object.keys(found)[0];
    if (first) {
      document.getElementById(`rg-${first}`)?.focus();
      return;
    }

    setSaving(true);
    setSaveError("");
    const input: RegisterInput = {
      patient_id: patientId,
      patient_name: p.name.trim(),
      age_years: p.years ? Number(p.years) : null,
      age_months: p.months ? Number(p.months) : null,
      age_days: p.days ? Number(p.days) : null,
      sex: p.sex,
      mobile: p.mobile ? normalizeIndianMobile(p.mobile) : null,
      email: p.email.trim() || null,
      address: p.address.trim() || null,
      doctor_id: doctorMatch?.id ?? null,
      doctor_name: doctorMatch ? `${doctorMatch.name}${doctorMatch.qualification ? `, ${doctorMatch.qualification}` : ""}` : p.doctor.trim() || null,
      centre_id: centreId || null,
      sample_source: source,
      home_collection_id: homeId,
      priority,
      clinical_notes: p.notes.trim() || null,
      collected,
      price_list_id: priceListId || null,
      tests: picked.map((x) => ({ test_id: x.test.id, price_inr: x.price })),
      discount_inr: disc,
      discount_note: discountNote.trim() || null,
      bill_to: billTo,
      account_name: billTo === "account" ? account.trim() : null,
      payment: paying > 0 ? { amount_inr: paying, mode, reference: reference.trim() || null } : null,
    };
    try {
      const res = await registerVisit(input);
      setDone({
        ...res,
        total,
        paid: paying,
        mode,
        ageY: input.age_years ?? null,
        ageM: input.age_months ?? null,
        ageD: input.age_days ?? null,
        snapshot: {
          name: input.patient_name,
          age: [p.years && `${p.years} Y`, p.months && `${p.months} M`, p.days && `${p.days} D`].filter(Boolean).join(" "),
          sex: p.sex,
          mobile: input.mobile ?? "",
          doctor: input.doctor_name ?? "Self",
          tests: picked,
          subtotal,
          discount: disc,
          billTo: billTo === "account" ? account.trim() : "Patient",
        },
      });
      window.scrollTo({ top: 0 });
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Couldn't save the registration.");
    } finally {
      setSaving(false);
    }
  };

  const reset = () => {
    setDone(null);
    setP(blank);
    setPatientId(null);
    setPicked([]);
    setDiscount("");
    setDiscountNote("");
    setBillTo("patient");
    setAccount("");
    setPayAmount(null);
    setReference("");
    setHomeId(null);
    setSource("lab");
    setPriority("routine");
    setCollected(true);
    setErrors({});
  };

  const printReceipt = () => {
    document.body.classList.add("print-receipt");
    window.print();
    window.setTimeout(() => document.body.classList.remove("print-receipt"), 500);
  };

  /* ---------- Saved ---------- */

  if (done) {
    const s = done.snapshot;
    return (
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
        <Card className="text-center">
          <CheckCircle2 className="mx-auto size-10 text-success" aria-hidden="true" />
          <h1 className="mt-3 text-2xl font-semibold text-fg">Registered</h1>
          <p className="mt-1 text-fg-muted">{s.name}</p>
          <div className="mt-5 grid grid-cols-2 gap-3 text-left">
            <div className="rounded-lg border border-line p-4">
              <p className="text-xs text-fg-subtle">Lab number</p>
              <p className="mt-1 font-mono text-xl font-semibold text-fg">{done.lab_no}</p>
            </div>
            <div className="rounded-lg border border-line p-4">
              <p className="text-xs text-fg-subtle">Bill</p>
              <p className="mt-1 font-mono text-xl font-semibold text-fg">{done.bill_no}</p>
              <p className="text-sm text-fg-muted">
                {rupees(done.total)} · paid {rupees(done.paid)}
                {done.total - done.paid > 0 ? <b className="text-danger"> · due {rupees(done.total - done.paid)}</b> : null}
              </p>
            </div>
          </div>
          <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-center">
            <Button href={`/admin/lab/visit/?id=${done.visit_id}`} icon={<ClipboardList />}>
              Enter results
            </Button>
            <SampleLabelsButton
              size="md"
              visit={{ lab_no: done.lab_no, patient_name: s.name, age_years: done.ageY, age_months: done.ageM, age_days: done.ageD, sex: s.sex, created_at: new Date().toISOString() }}
              tests={s.tests.map((x) => ({ test_id: x.test.id, test_name: x.test.name }))}
            />
            <Button variant="secondary" icon={<Printer />} onClick={printReceipt}>
              Print receipt
            </Button>
            <Button variant="secondary" icon={<UserPlus />} onClick={reset}>
              Next patient
            </Button>
          </div>
        </Card>

        <div id="print-area" className="hidden print:block">
          <div className="mx-auto max-w-[80mm] font-sans text-[11px] leading-snug text-black">
            <p className="text-center text-sm font-bold">{siteConfig.businessName}</p>
            <p className="text-center">{siteConfig.address}</p>
            <p className="text-center">{siteConfig.displayPhone}</p>
            <hr className="my-2 border-black" />
            <p>
              Bill: <b>{done.bill_no}</b> · Lab no: <b>{done.lab_no}</b>
            </p>
            <p>{new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }).format(new Date())}</p>
            <p>
              {s.name} · {s.age} · {s.sex}
            </p>
            <p>Ref: {s.doctor}</p>
            <hr className="my-2 border-black" />
            {s.tests.map((x) => (
              <p key={x.test.id} className="flex justify-between gap-2">
                <span>{x.test.name}</span>
                <span>{rupees(x.price)}</span>
              </p>
            ))}
            <hr className="my-2 border-black" />
            <p className="flex justify-between">
              <span>Subtotal</span>
              <span>{rupees(s.subtotal)}</span>
            </p>
            {s.discount ? (
              <p className="flex justify-between">
                <span>Discount</span>
                <span>-{rupees(s.discount)}</span>
              </p>
            ) : null}
            <p className="flex justify-between font-bold">
              <span>Total</span>
              <span>{rupees(done.total)}</span>
            </p>
            <p className="flex justify-between">
              <span>Paid ({PAYMENT_MODES.find((m) => m.value === done.mode)?.label})</span>
              <span>{rupees(done.paid)}</span>
            </p>
            <p className="flex justify-between font-bold">
              <span>Balance</span>
              <span>{rupees(done.total - done.paid)}</span>
            </p>
            {s.billTo !== "Patient" ? <p>Billed to: {s.billTo}</p> : null}
            <hr className="my-2 border-black" />
            <p className="text-center">Reports on WhatsApp and at novadiagnosticslab.com</p>
          </div>
        </div>
      </div>
    );
  }

  /* ---------- Form ---------- */

  if (loadError) {
    return (
      <div className="flex flex-col gap-6">
        <h1 className="text-2xl font-semibold tracking-tight text-fg">New registration</h1>
        <Alert tone="danger">{loadError}</Alert>
      </div>
    );
  }
  if (!master) {
    return (
      <div className="flex flex-col gap-4" aria-busy="true">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  if (master.tests.length === 0) {
    return (
      <div className="flex flex-col gap-6">
        <h1 className="text-2xl font-semibold tracking-tight text-fg">New registration</h1>
        <Card padded={false}>
          <EmptyState
            icon={<FlaskConical />}
            title="Add tests first"
            description="The test master is empty. Load the starter catalogue (CBC, LFT, KFT, lipid, thyroid, sugar, urine and more) in one click, or add your own tests."
            action={
              <div className="flex flex-col gap-2 sm:flex-row">
                <Button href="/admin/lab/master/?starter=1">Load starter catalogue</Button>
                <Button href="/admin/lab/master" variant="secondary">
                  Open test master
                </Button>
              </div>
            }
          />
        </Card>
      </div>
    );
  }

  const err = (k: string) => errors[k] || undefined;
  const set = (k: keyof typeof blank, v: string) => {
    setP((x) => ({ ...x, [k]: v }));
    setErrors((e) => ({ ...e, [k === "years" || k === "months" || k === "days" ? "age" : k]: "" }));
  };

  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-fg">New registration</h1>
          <p className="mt-1 text-sm text-fg-subtle">Patient, tests and bill in one go. The lab number is given when you save.</p>
        </div>
        {homeId ? <Badge tone="info">From a home-collection booking</Badge> : null}
      </div>

      <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
        <div className="flex min-w-0 flex-col gap-6">
          {/* Patient */}
          <Card>
            <h2 className="font-semibold text-fg">Patient</h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-[1fr_auto] sm:items-end">
              <Field id="rg-mobile" label="Mobile" optional hint="Look up to reuse an earlier patient's details." error={err("mobile")}>
                <Input
                  id="rg-mobile"
                  inputMode="tel"
                  value={p.mobile}
                  onChange={(e) => set("mobile", e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void lookup();
                    }
                  }}
                  aria-invalid={errors.mobile ? true : undefined}
                  aria-describedby={describedBy("rg-mobile", { hint: !errors.mobile, error: errors.mobile })}
                />
              </Field>
              <Button variant="secondary" icon={<Search />} onClick={() => void lookup()} className="sm:mb-[1.625rem]">
                Look up
              </Button>
            </div>
            {matches.length ? (
              <div className="mt-3 flex flex-wrap gap-2">
                {matches.map((m, i) => (
                  <button
                    key={`${m.name}-${i}`}
                    type="button"
                    onClick={() => pickMatch(m)}
                    className="rounded-md border border-line-strong bg-canvas px-3 py-2 text-left text-sm hover:border-primary"
                  >
                    <span className="block font-medium text-fg">{m.name}</span>
                    <span className="block text-xs text-fg-subtle">
                      {[m.age_years != null ? `${m.age_years} y` : null, m.sex, m.source === "visit" ? "earlier visit" : "patient record"].filter(Boolean).join(" · ")}
                    </span>
                  </button>
                ))}
                <button type="button" onClick={() => setMatches([])} className="px-2 text-sm text-fg-subtle hover:text-fg">
                  New person
                </button>
              </div>
            ) : null}

            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Field id="rg-name" label="Full name" required error={err("name")}>
                <Input id="rg-name" value={p.name} onChange={(e) => { set("name", e.target.value); setPatientId(null); }} aria-invalid={errors.name ? true : undefined} aria-describedby={describedBy("rg-name", { error: errors.name })} />
              </Field>
              <div>
                <p className="text-sm font-medium text-fg">
                  Age <span className="text-danger" aria-hidden="true">*</span>
                </p>
                <div className="mt-1.5 grid grid-cols-3 gap-2">
                  <Input id="rg-age" inputMode="numeric" aria-label="Years" placeholder="Years" value={p.years} onChange={(e) => set("years", e.target.value.replace(/\D/g, "").slice(0, 3))} aria-invalid={errors.age ? true : undefined} />
                  <Input inputMode="numeric" aria-label="Months" placeholder="Months" value={p.months} onChange={(e) => set("months", e.target.value.replace(/\D/g, "").slice(0, 2))} />
                  <Input inputMode="numeric" aria-label="Days" placeholder="Days" value={p.days} onChange={(e) => set("days", e.target.value.replace(/\D/g, "").slice(0, 2))} />
                </div>
                {errors.age ? <p className="mt-1.5 text-sm font-medium text-danger">{errors.age}</p> : null}
              </div>
              <div>
                <p id="rg-sex-label" className="text-sm font-medium text-fg">
                  Sex <span className="text-danger" aria-hidden="true">*</span>
                </p>
                <div id="rg-sex" tabIndex={-1} className="mt-1.5">
                  <Segmented<Sex>
                    label="Sex"
                    value={(p.sex || "none") as Sex}
                    onChange={(v) => set("sex", v)}
                    options={[
                      { value: "female", label: "Female" },
                      { value: "male", label: "Male" },
                      { value: "other", label: "Other" },
                    ]}
                  />
                </div>
                {errors.sex ? <p className="mt-1.5 text-sm font-medium text-danger">{errors.sex}</p> : null}
              </div>
              <Field id="rg-email" label="Email" optional hint="Report also reaches their patient account." error={err("email")}>
                <Input id="rg-email" type="email" value={p.email} onChange={(e) => set("email", e.target.value)} aria-invalid={errors.email ? true : undefined} aria-describedby={describedBy("rg-email", { hint: !errors.email, error: errors.email })} />
              </Field>
              <div className="sm:col-span-2">
                <Field id="rg-address" label="Address" optional>
                  <Input id="rg-address" value={p.address} onChange={(e) => set("address", e.target.value)} />
                </Field>
              </div>
            </div>
          </Card>

          {/* Referral and sample */}
          <Card>
            <h2 className="font-semibold text-fg">Referral and sample</h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Field id="rg-doctor" label="Referred by" optional hint={p.doctor && !doctorMatch ? "Not in the doctors list yet." : "Leave blank for self."}>
                <Input id="rg-doctor" list="rg-doctors" value={p.doctor} onChange={(e) => set("doctor", e.target.value)} aria-describedby="rg-doctor-hint" />
              </Field>
              <datalist id="rg-doctors">
                {master.doctors.filter((d) => d.is_active).map((d) => (
                  <option key={d.id} value={d.name}>
                    {[d.qualification, d.clinic].filter(Boolean).join(", ")}
                  </option>
                ))}
              </datalist>
              {p.doctor.trim() && !doctorMatch ? (
                <div className="sm:pt-7">
                  <Button variant="ghost" size="sm" onClick={() => void addDoctor()}>
                    Save &quot;{p.doctor.trim()}&quot; to doctors
                  </Button>
                </div>
              ) : (
                <span className="hidden sm:block" />
              )}
              {master.centres.length ? (
                <Field id="rg-centre" label="Collection centre" optional>
                  <Select
                    id="rg-centre"
                    value={centreId}
                    onChange={(e) => {
                      setCentreId(e.target.value);
                      const c = master.centres.find((x) => x.id === e.target.value);
                      if (c?.price_list_id) applyPriceList(c.price_list_id);
                    }}
                  >
                    <option value="">Main lab</option>
                    {master.centres.filter((c) => c.is_active).map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              ) : null}
              <div>
                <p className="text-sm font-medium text-fg">Sample from</p>
                <div className="mt-1.5">
                  <Segmented
                    label="Sample from"
                    value={source}
                    onChange={setSource}
                    options={[
                      { value: "lab", label: "Lab" },
                      { value: "home", label: "Home" },
                      { value: "outside", label: "Outside" },
                    ]}
                  />
                </div>
              </div>
              <div>
                <p className="text-sm font-medium text-fg">Priority</p>
                <div className="mt-1.5">
                  <Segmented
                    label="Priority"
                    value={priority}
                    onChange={setPriority}
                    options={[
                      { value: "routine", label: "Routine" },
                      { value: "urgent", label: "Urgent" },
                    ]}
                  />
                </div>
              </div>
              <div className="sm:pt-6">
                <Checkbox id="rg-collected" checked={collected} onChange={(e) => setCollected(e.target.checked)} label="Sample collected now" />
              </div>
              <div className="sm:col-span-2">
                <Field id="rg-notes" label="Clinical notes" optional>
                  <Textarea id="rg-notes" rows={2} value={p.notes} onChange={(e) => set("notes", e.target.value)} />
                </Field>
              </div>
            </div>
          </Card>

          {/* Tests */}
          <Card>
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-semibold text-fg">Tests</h2>
              <span className="text-sm text-fg-subtle">Type a code or name, press Enter to add</span>
            </div>
            <div className="relative mt-4">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" aria-hidden="true" />
              <input
                ref={searchRef}
                id="rg-tests"
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    if (results[0]) add(results[0]);
                  }
                }}
                placeholder="e.g. CBC, TSH, lipid"
                aria-label="Add a test"
                aria-invalid={errors.tests ? true : undefined}
                className="h-11 w-full rounded-md border border-line-input bg-surface pl-9 pr-3 text-sm text-fg shadow-xs outline-none placeholder:text-fg-subtle focus:border-focus focus:shadow-focus"
              />
              {results.length ? (
                <ul className="absolute inset-x-0 top-full z-20 mt-1 max-h-72 overflow-auto rounded-md border border-line bg-surface shadow-lg">
                  {results.map((t, i) => (
                    <li key={t.id}>
                      <button
                        type="button"
                        onClick={() => add(t)}
                        className={`flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left text-sm hover:bg-surface-muted ${i === 0 ? "bg-surface-muted/60" : ""}`}
                      >
                        <span className="min-w-0">
                          <span className="font-mono text-xs text-fg-subtle">{t.code}</span> <span className="font-medium text-fg">{t.name}</span>
                        </span>
                        <span className="tabular text-fg-muted">{rupees(priceFor(t))}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
            {errors.tests ? <p className="mt-1.5 text-sm font-medium text-danger">{errors.tests}</p> : null}
            {picked.length ? (
              <ul className="mt-4 divide-y divide-line rounded-lg border border-line">
                {picked.map((x) => (
                  <li key={x.test.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                    <span className="min-w-0">
                      <span className="font-mono text-xs text-fg-subtle">{x.test.code}</span> <span className="font-medium text-fg">{x.test.name}</span>
                      {x.test.sample_type ? <span className="block text-xs text-fg-subtle">{[x.test.sample_type, x.test.container].filter(Boolean).join(" · ")}</span> : null}
                    </span>
                    <span className="flex items-center gap-2">
                      <span className="tabular font-medium">{rupees(x.price)}</span>
                      <button
                        type="button"
                        aria-label={`Remove ${x.test.name}`}
                        onClick={() => setPicked((l) => l.filter((y) => y.test.id !== x.test.id))}
                        className="grid size-8 place-items-center rounded-md text-fg-subtle hover:bg-surface-muted hover:text-fg"
                      >
                        <X className="size-4" />
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
          </Card>
        </div>

        {/* Bill */}
        <aside className="flex flex-col gap-4 xl:sticky xl:top-6 xl:self-start">
          <Card>
            <h2 className="font-semibold text-fg">Bill</h2>
            {master.priceLists.length > 1 ? (
              <Field id="rg-pricelist" label="Price list" className="mt-4">
                <Select id="rg-pricelist" value={priceListId} onChange={(e) => applyPriceList(e.target.value)}>
                  {master.priceLists.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : null}
            <dl className="mt-4 flex flex-col gap-2 text-sm">
              <div className="flex justify-between">
                <dt className="text-fg-muted">
                  {picked.length} test{picked.length === 1 ? "" : "s"}
                </dt>
                <dd className="tabular">{rupees(subtotal)}</dd>
              </div>
            </dl>
            <div className="mt-3 grid grid-cols-[1fr_auto] items-end gap-2">
              <Field id="rg-discount" label="Discount (₹)" optional>
                <Input id="rg-discount" inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value.replace(/[^\d.]/g, ""))} />
              </Field>
              <div className="flex gap-1 pb-0.5">
                {[10, 20].map((pct) => (
                  <button key={pct} type="button" onClick={() => setDiscount(String(Math.round((subtotal * pct) / 100)))} className="h-10 rounded-md border border-line-strong px-2 text-xs font-medium hover:bg-surface-muted">
                    {pct}%
                  </button>
                ))}
              </div>
            </div>
            {disc > 0 ? (
              <Field id="rg-discnote" label="Reason for discount" optional className="mt-3">
                <Input id="rg-discnote" value={discountNote} onChange={(e) => setDiscountNote(e.target.value)} placeholder="Senior citizen, staff, doctor's request…" />
              </Field>
            ) : null}
            <div className="mt-4 flex items-baseline justify-between border-t border-line pt-4">
              <span className="font-semibold text-fg">Total</span>
              <span className="tabular text-2xl font-semibold text-fg">{rupees(total)}</span>
            </div>

            <div className="mt-4">
              <Segmented
                label="Bill to"
                value={billTo}
                onChange={(v) => {
                  setBillTo(v);
                  setPayAmount(null);
                }}
                options={[
                  { value: "patient", label: "Patient pays" },
                  { value: "account", label: "On account" },
                ]}
              />
            </div>
            {billTo === "account" ? (
              <Field id="rg-account" label="Company or panel" className="mt-3" error={err("account")}>
                <Input id="rg-account" value={account} onChange={(e) => setAccount(e.target.value)} aria-invalid={errors.account ? true : undefined} />
              </Field>
            ) : null}

            <div className="mt-4 grid grid-cols-2 gap-2">
              <Field id="rg-pay" label="Received now" error={err("pay")}>
                <Input id="rg-pay" inputMode="decimal" value={payAmount ?? String(paying)} onChange={(e) => setPayAmount(e.target.value.replace(/[^\d.]/g, ""))} />
              </Field>
              <Field id="rg-mode" label="Mode">
                <Select id="rg-mode" value={mode} onChange={(e) => setMode(e.target.value as PaymentMode)}>
                  {PAYMENT_MODES.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            {mode !== "cash" && paying > 0 ? (
              <Field id="rg-ref" label="Reference" optional className="mt-3">
                <Input id="rg-ref" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="UPI ref, cheque no…" />
              </Field>
            ) : null}
            <p className={`mt-3 flex justify-between text-sm ${balance > 0 ? "font-semibold text-danger" : "text-fg-muted"}`}>
              <span>Balance due</span>
              <span className="tabular">{rupees(Math.max(balance, 0))}</span>
            </p>

            {saveError ? (
              <Alert tone="danger" className="mt-4">
                {saveError}
              </Alert>
            ) : null}
            <Button type="submit" size="lg" block className="mt-5" loading={saving}>
              {saving ? "Saving…" : "Register and bill"}
            </Button>
          </Card>
          <p className="px-1 text-xs text-fg-subtle">
            Results for every parameter are created automatically. Enter them from the <Link href="/admin/lab" className="font-medium text-accent hover:underline">worklist</Link>.
          </p>
        </aside>
      </div>
    </form>
  );
}
