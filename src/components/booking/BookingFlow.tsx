"use client";

import { useVisit } from "@/components/VisitSelection";
import { matchesCatalogue } from "@/lib/catalogueSearch";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Building2, Home, ArrowLeft, ArrowRight, CalendarCheck, Check, CheckCircle2, MessageCircle, Phone, Search, X } from "lucide-react";
import { PatientSelect } from "@/components/forms/PatientSelect";
import { Alert, Button, Checkbox, Field, Input, Textarea, describedBy } from "@/components/ds";
import { FileDrop } from "@/components/forms/FileDrop";
import { bookingDaysAhead, collectionWindows, servicePincodes, siteConfig } from "@/config/site";
import { estimate, inr, offer, type BookingQuote, type VisitMode } from "@/lib/booking";
import { rateRequired, useBookingCatalogue } from "./Catalogue";
import { Quote } from "./Quote";
import { cn, fastingLabel, getCallUrl, getWhatsappUrl, isValidIndianMobile, normalizeIndianMobile } from "@/lib/utils";

const STEPS = ["Tests", "Visit", "Patient", "Date and time", "Review"] as const;
type Mode = "items" | "prescription" | "unsure";

/* ---------- Dates in India time ---------- */

function istParts(d = new Date()) {
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
}

function nextDays(n: number, date: string) {
  const base = new Date(`${date}T00:00:00Z`);
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(base.getTime() + i * 86_400_000);
    return {
      value: d.toISOString().slice(0, 10),
      weekday: d.toLocaleDateString("en-IN", { weekday: "short", timeZone: "UTC" }),
      day: d.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }),
    };
  });
}

/** Start of a window like "7:30 to 8:30 am" in minutes after midnight. */
function windowStart(w: string) {
  const m = w.toLowerCase().match(/(\d{1,2})(?::(\d{2}))?/);
  if (!m) return 0;
  const meridiem = w.toLowerCase().match(/am|pm/)?.[0];
  let h = Number(m[1]) % 12;
  if (meridiem === "pm") h += 12;
  return h * 60 + Number(m[2] ?? 0);
}

/** Storage path for an uploaded prescription. Kept outside the component so render stays pure. */
function uploadName(mobile: string, ext: string) {
  return `${Date.now()}_${mobile}.${ext}`;
}

/** Whole years from a date of birth to today. */
function yearsSince(dob: string) {
  return Math.max(0, Math.floor((Date.now() - Date.parse(dob)) / (365.25 * 86_400_000)));
}

/* ---------- Component ---------- */

type Patient = { name: string; age: string; sex: string; mobile: string; email: string };
type FamilyRow = { id: string; full_name: string; relation: string; date_of_birth: string | null; sex: string | null; mobile: string | null };
type Account = { userId: string; email: string; name: string; phone: string; family: FamilyRow[] };
type Address = { pincode: string; house: string; building: string; locality: string; landmark: string };

export function BookingFlow() {
  const { items: catalogue, bySlug, ready, error: pricesFailed, refresh } = useBookingCatalogue();
  const [visit, setVisit] = useState<VisitMode>("lab");
  const lab = visit === "lab";
  const requestId = useRef<string | null>(null);
  const [receipt, setReceipt] = useState<BookingQuote | null>(null);
  const [step, setStep] = useState(0);
  const [editing, setEditing] = useState(false);
  const [mode, setMode] = useState<Mode>("items");
  const { selected, setSelected } = useVisit();
  const [query, setQuery] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState("");
  const [address, setAddress] = useState<Address>({ pincode: "", house: "", building: "", locality: "", landmark: "" });
  const [patient, setPatient] = useState<Patient>({ name: "", age: "", sex: "", mobile: "", email: "" });
  const [date, setDate] = useState("");
  const [slot, setSlot] = useState("");
  const [notes, setNotes] = useState("");
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [submittedTests, setSubmittedTests] = useState("");
  const [now, setNow] = useState(() => istParts());
  const clear = (key: string) => setErrors((e) => (e[key] ? { ...e, [key]: "" } : e));
  // Signed-in patients: link the booking to their account and offer their family.
  const [account, setAccount] = useState<Account | null>(null);
  const [familyId, setFamilyId] = useState<string | null>(null);
  const [forWho, setForWho] = useState<string>("");

  useEffect(() => {
    let signedIn = false;
    try {
      signedIn = Boolean(localStorage.getItem("nova-patient-auth"));
    } catch {
      signedIn = false;
    }
    if (!signedIn) return;
    void (async () => {
      const { patientSupabase } = await import("@/lib/supabase/patientClient");
      const { data } = await patientSupabase.auth.getSession();
      const u = data.session?.user;
      if (!u) return;
      const meta = (u.user_metadata ?? {}) as Record<string, unknown>;
      const fam = await patientSupabase.from("family_members").select("id, full_name, relation, date_of_birth, sex, mobile").order("created_at");
      setAccount({
        userId: u.id,
        email: u.email ?? "",
        name: typeof meta.full_name === "string" ? meta.full_name : "",
        phone: typeof meta.phone === "string" ? meta.phone : typeof meta.mobile_unverified === "string" ? meta.mobile_unverified : "",
        family: (fam.data ?? []) as FamilyRow[],
      });
    })();
  }, []);

  const pickPerson = (key: string) => {
    setForWho(key);
    setErrors({});
    if (!account) return;
    if (key === "me") {
      setFamilyId(null);
      setPatient((p) => ({ ...p, name: account.name, age: "", sex: "", mobile: account.phone, email: account.email }));
      return;
    }
    if (key === "other") {
      setFamilyId(null);
      setPatient({ name: "", age: "", sex: "", mobile: account.phone || "", email: account.email || "" });
      return;
    }
    const f = account.family.find((x) => x.id === key);
    if (!f) return;
    setFamilyId(f.id);
    const age = f.date_of_birth ? String(yearsSince(f.date_of_birth)) : "";
    setPatient({
      name: f.full_name,
      age,
      sex: f.sex ? f.sex[0].toUpperCase() + f.sex.slice(1) : "",
      mobile: f.mobile || account.phone || "",
      email: account.email || "",
    });
  };

  const prefilled = useRef(false);
  // Prefill from links: /book/?item=cbc or ?pincode=400703
  useEffect(() => {
    if (prefilled.current) return;
    prefilled.current = true;
    const params = new URLSearchParams(window.location.search);
    const item = params.get("item");
    // Several at once, e.g. from the prescription reader: ?items=cbc,lipid-profile
    const many = (params.get("items") ?? "").split(",").map((x) => x.trim()).filter((x) => bySlug.has(x) || rateRequired(x));
    const pin = params.get("pincode");
    const home = pin || params.get("visit") === "home";
    void Promise.resolve().then(() => {
      const incoming = many.length ? many : item && (bySlug.has(item) || rateRequired(item)) ? [item] : [];
      if (home) setVisit("home");
      if (incoming.length) setSelected(previous => [...new Set([...previous, ...incoming])]);
      if (pin && /^\d{6}$/.test(pin)) setAddress((a) => ({ ...a, pincode: pin }));
      setNow(istParts());
    });
  }, [setSelected, bySlug]);

  const days = useMemo(() => nextDays(bookingDaysAhead, now.date), [now.date]);
  const area = servicePincodes[address.pincode];
  const items = mode === "items" ? selected.map((s) => bySlug.get(s)!).filter(Boolean) : [];
  const fastingItems = items.filter(i => /^yes$|fasting required/i.test(i.fasting));
  const missing = mode === "items" ? selected.filter(slug => !bySlug.has(slug) || (rateRequired(slug) && !bySlug.get(slug)?.rate)) : [];
  const quote = estimate(items.map(i => i.rate), visit);
  const fullAddress = lab ? siteConfig.address : [address.house, address.building, address.locality, address.landmark ? "Landmark: " + address.landmark : "", area && area + " " + address.pincode].filter(Boolean).map(s => s!.trim()).join(", ");

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const pool = catalogue.filter((i) => !selected.includes(i.slug));
    if (!q) return pool.filter(i => siteConfig.popularTests.includes(i.slug)).slice(0, 6);
    return pool.filter(i => matchesCatalogue(q, i.slug, i.name, i.meta, i.rate?.code ?? "", i.rate?.name ?? ""));
  }, [query, selected, catalogue]);

  const slotAvailable = (w: string, current = now) =>
    date > current.date || (date === current.date && windowStart(w) > current.minutes + 90);

  /* ---------- Validation per step ---------- */

  const validate = (s: number) => {
    const e: Record<string, string> = {};
    if (s === 0) {
      if (mode === "items" && selected.length === 0) e.items = "Add at least one test or package, or choose another option below.";
      if (mode === "items" && missing.length) e.items = "Check the test prices before continuing.";
      if (mode === "prescription" && !file) e.file = fileError || "Add a photo or PDF of the prescription.";
    }
    if (s === 1 && !lab) {
      if (!/^\d{6}$/.test(address.pincode)) e.pincode = "Enter your 6-digit pincode.";
      else if (!area) e.pincode = "We don't collect at this pincode yet.";
      if (!address.house.trim()) e.house = "Enter the flat or house number.";
      if (!address.building.trim()) e.building = "Enter the building or society name.";
      if (!address.locality.trim()) e.locality = "Enter the street, sector or area.";
    }
    if (s === 2) {
      if (!patient.name.trim()) e.name = "Enter the patient's full name.";
      const age = Number(patient.age);
      if (!patient.age || !Number.isFinite(age) || age < 0 || age > 120) e.age = "Enter the age in years.";
      if (!patient.sex) e.sex = "Choose one. Normal ranges differ by sex.";
      if (!isValidIndianMobile(patient.mobile)) e.mobile = "Enter a 10-digit Indian mobile number.";
      if (patient.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(patient.email.trim())) e.email = "Check the email address, or leave it blank.";
    }
    if (s === 3) {
      const current = istParts();
      setNow(current);
      if (!date) e.date = "Choose a date.";
      if (!slot) e.slot = "Choose a time window.";
      else if (date && !slotAvailable(slot, current)) e.slot = "That window has passed. Choose a later one.";
    }
    if (s === 4 && !consent) e.consent = "Please tick this box so the lab can contact you about this booking.";
    setErrors(e);
    const first = Object.keys(e)[0];
    if (first) document.getElementById(`bk-${first}`)?.focus();
    return !first;
  };

  const edit = (index: number) => {
    setEditing(true);
    setConsent(false);
    setStep(index);
    setErrors({});
    window.scrollTo({ top: 0, behavior: "auto" });
  };
  const next = () => {
    if (!validate(step)) return;
    setStep(editing ? STEPS.length - 1 : step + 1);
    setEditing(false);
    window.scrollTo({ top: 0, behavior: "auto" });
  };
  const back = () => {
    setErrors({});
    setEditing(false);
    setConsent(false);
    setStep((s) => Math.max(s - 1, 0));
    window.scrollTo({ top: 0, behavior: "auto" });
  };

  /* ---------- Submit ---------- */

  const whatLabel =
    mode === "items" ? items.map((i) => i.name).join(", ") : mode === "prescription" ? "As per attached prescription" : "Not sure yet. Please call to advise";

  const submit = async () => {
    if (submitting) return;
    if (missing.length) { edit(0); return; }
    // A slot can expire while the patient is on the review screen.
    if (!validate(3)) {
      setEditing(true);
      setStep(3);
      window.scrollTo({ top: 0, behavior: "auto" });
      return;
    }
    if (!validate(4)) return;
    setSubmitting(true);
    setSubmitError("");
    try {
      const { patientSupabase: supabase } = await import("@/lib/supabase/patientClient");
      const session = (await supabase.auth.getSession()).data.session;
      if (session?.user.id !== account?.userId) {
        setSubmitError("Your sign-in changed. Please reopen booking to confirm the account.");
        return;
      }
      requestId.current ??= crypto.randomUUID();
      const mobile = normalizeIndianMobile(patient.mobile);
      let prescriptionFilePath: string | null = null;
      if (mode === "prescription" && file) {
        const ext = file.name.split(".").pop() ?? "bin";
        const { data, error } = await supabase.storage
          .from("home-collection-prescriptions")
          .upload(uploadName(mobile, ext), file, { contentType: file.type, upsert: false });
        if (error) throw error;
        prescriptionFilePath = data.path;
      }
      const noteLines = [
        `Patient: ${patient.age} y, ${patient.sex}.`,
        fastingItems.length ? `Fasting needed for: ${fastingItems.map((i) => i.name).join(", ")}.` : "",
        notes.trim() ? `Patient's note: ${notes.trim()}` : "",
        "Booked through the website booking flow.",
      ].filter(Boolean);

      const row = {
        id: requestId.current,
        visit_mode: visit,
        full_name: patient.name.trim(),
        mobile,
        email: patient.email.trim().toLowerCase() || null,
        area_location: lab ? "Nova Diagnostics, Vashi" : `${address.locality.trim()}, ${area} (${address.pincode})`,
        full_address: fullAddress,
        preferred_date: date,
        preferred_time_slot: slot,
        test_package_required: whatLabel,
        fasting_preference: fastingItems.length ? `Fasting required (${fastingItems.map((i) => fastingLabel(i.fasting)).join("; ")})` : null,
        notes: noteLines.join("\n"),
        prescription_file_path: prescriptionFilePath,
        pincode: lab ? null : address.pincode,
        patient_age: Number(patient.age),
        patient_sex: patient.sex.toLowerCase(),
        items: mode === "items" ? items.map((i) => ({ slug: i.slug, kind: i.kind, name: i.name, code: i.rate?.code, price_inr: i.rate?.price_inr })) : [],
        booking_source: account ? "website_account" : "website",
      };
      // A retry uses the same UUID, even when the previous response was lost.
      // Never silently change a signed-in patient's request into a guest one.
      const { error } = await supabase.from("home_collection_requests").insert({
        ...row, account_user_id: account?.userId ?? null, family_member_id: familyId,
      });
      if (error) {
        if (error.message.includes("BOOKING_PRICE_CHANGED")) {
          setConsent(false);
          setEditing(false);
          setStep(0);
          refresh();
          setErrors({ items: "A lab price or test changed. Please check your updated selection." });
          window.scrollTo(0, 0);
          return;
        }
        if (error.message.includes("Choose a new visit date")) {
          setNow(istParts());
          setSlot("");
          edit(3);
          setErrors({ slot: "Please select a new time window." });
          return;
        }
        if (error.code === "23505") {
          setSubmitError("This request may already be with Nova. Check your bookings or call the lab before trying again.");
          return;
        }
        throw error;
      }
      setReceipt(quote);
      if (mode === "items") setSelected([]);
      setSubmittedTests(whatLabel);
      window.scrollTo({ top: 0, behavior: "auto" });
    } catch {
      setSubmitError(`We couldn't send your booking. Please try again, or call ${siteConfig.displayPhone}.`);
    } finally {
      setSubmitting(false);
    }
  };

  const dayLabel = days.find((d) => d.value === date);

  /* ---------- Done ---------- */

  if (submittedTests) {
    const waText = `Hello Nova Diagnostics, I requested a ${lab ? "lab visit" : "home collection"} on ${dayLabel?.weekday} ${dayLabel?.day}, ${slot}.`;
    return (
      <Shell>
        <div role="status" className="mx-auto flex max-w-xl flex-col items-center rounded-2xl border border-success-line bg-surface p-8 text-center shadow-sm sm:p-10">
          <span className="grid size-14 place-items-center rounded-full bg-success-soft text-success">
            <CheckCircle2 className="size-7" aria-hidden="true" />
          </span>
          <h1 className="mt-5 font-display text-display-md font-medium text-fg">Booking request received</h1>
          <p className="mt-3 text-[0.9375rem] leading-7 text-fg-muted">
            We&apos;ll call or WhatsApp {patient.mobile ? <b className="text-fg">{normalizeIndianMobile(patient.mobile)}</b> : "you"} to confirm the slot, price and preparation.
          </p>
          <dl className="mt-6 w-full divide-y divide-line rounded-lg border border-line text-left text-sm">
            <Row label="For">{patient.name.trim()}</Row>
            <Row label="When">
              {dayLabel?.weekday} {dayLabel?.day}, {slot}
            </Row>
            <Row label="Visit">{lab ? "Nova Diagnostics, Vashi" : "Home collection · " + area}</Row>
            <Row label="Tests">{submittedTests}</Row>
          </dl>

          {receipt && <div className="mt-5 w-full text-left"><Quote quote={receipt} visit={visit} lines /></div>}
          {account && <Button className="mt-5" href="/patient/bookings/">View my bookings</Button>}
          <div className="mt-6 grid w-full min-w-0 gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
            <Button href={getWhatsappUrl(waText)} variant="secondary" block icon={<MessageCircle />}>
              WhatsApp the lab
            </Button>
            <Button href="/" block>
              Back to home
            </Button>
          </div>
        </div>
      </Shell>
    );
  }

  /* ---------- Steps ---------- */

  return (
    <Shell>
      <ol className="flex flex-wrap items-center gap-2" aria-label="Booking steps">
        {STEPS.map((label, i) => (
          <li key={label} className="flex items-center gap-2">
            <span
              aria-current={i === step ? "step" : undefined}
              className={cn(
                "inline-flex items-center gap-2 text-sm",
                i === step ? "font-semibold text-fg" : i < step ? "text-fg-muted" : "text-fg-subtle",
              )}
            >
              <span
                className={cn(
                  "grid size-6 place-items-center rounded-full text-xs font-semibold",
                  i < step ? "bg-success text-fg-inverse" : i === step ? "bg-primary text-fg-inverse" : "bg-surface-sunken text-fg-muted",
                )}
              >
                {i < step ? <Check className="size-3.5" aria-hidden="true" /> : i + 1}
              </span>
              <span className={cn(i !== step && "hidden sm:inline")}>{label}</span>
            </span>
            {i < STEPS.length - 1 ? <span className="h-px w-5 bg-line-strong" aria-hidden="true" /> : null}
          </li>
        ))}
      </ol>

      <div className="mt-8 grid gap-8 lg:grid-cols-[1fr_20rem]">
        <div className="min-w-0 rounded-2xl border border-line bg-surface p-5 shadow-xs sm:p-8">
          {step === 0 ? (
            <StepTitle title="Book a test" text="Choose your tests first. Then visit our Vashi lab or request free home collection." />
          ) : step === 1 ? (
            <StepTitle title="Choose your visit" text="Compare both options for the same tests. Pay when your sample is collected." />
          ) : step === 2 ? (
            <StepTitle title="Who is the test for?" text="Age and sex are needed to read results against the right normal ranges." />
          ) : step === 3 ? (
            <StepTitle title="Pick a date and time" text="Choose a window. We confirm the exact time by call or WhatsApp." />
          ) : (
            <StepTitle title="Review your booking" text="Check the details, then send your booking request." />
          )}

          <div className="mt-6 flex flex-col gap-6">
            {step === 0 ? (
              <>
                <div role="radiogroup" aria-label="How would you like to book" className="grid gap-2 sm:grid-cols-3">
                  {(
                    [
                      ["items", "Choose tests", "Search the catalogue"],
                      ["prescription", "I have a prescription", "Upload a photo or PDF"],
                      ["unsure", "Not sure", "We'll call and advise"],
                    ] as const
                  ).map(([value, title, text]) => (
                    <button
                      key={value}
                      type="button"
                      role="radio"
                      aria-checked={mode === value}
                      onClick={() => {
                        setMode(value);
                        setErrors({});
                      }}
                      className={cn(
                        "rounded-xl border p-4 text-left transition-colors",
                        mode === value ? "border-primary bg-surface shadow-[0_0_0_1px_var(--color-primary)]" : "border-line-strong bg-canvas hover:border-ink-300",
                      )}
                    >
                      <span className="block font-semibold text-fg">{title}</span>
                      <span className="block text-sm text-fg-subtle">{text}</span>
                    </button>
                  ))}
                </div>

                {mode === "items" ? (
                  <div className="flex flex-col gap-4">
                    <p className="text-sm text-accent">{offer}</p>
                    {pricesFailed ? <Alert tone="warning">Prices could not load. <button className="font-semibold underline" onClick={refresh}>Retry prices</button></Alert>
                      : !ready ? <p role="status">Checking lab prices…</p>
                      : missing.length > 0 && <Alert tone="warning">A selected test is no longer available. <button className="underline" onClick={() => setSelected(selected.filter(s => !missing.includes(s)))}>Remove unavailable tests</button></Alert>}
                    {items.length ? (
                      <ul className="flex flex-col divide-y divide-line rounded-xl border border-line" aria-label="Selected">
                        {items.map((i) => (
                          <li key={i.slug} className="flex items-center justify-between gap-4 px-4 py-3">
                            <span className="min-w-0">
                              <span className="block font-medium text-fg">{i.name}</span>
                              <span className="block text-sm text-fg-subtle">
                                {i.kind === "package" ? "Package" : "Test"} · {fastingLabel(i.fasting)}
                              </span>
                            </span>
                            <span className="flex items-center gap-3">
                              {i.rate ? <span className="tabular-nums font-semibold text-fg">{inr(i.rate.price_inr)}</span> : <span className="text-sm">Ask Nova</span>}
                              <button
                                type="button"
                                onClick={() => setSelected((s) => s.filter((x) => x !== i.slug))}
                                aria-label={`Remove ${i.name}`}
                                className="grid size-9 place-items-center rounded-md text-fg-subtle hover:bg-surface-muted hover:text-fg"
                              >
                                <X className="size-4" />
                              </button>
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    <div className="relative">
                      <label htmlFor="bk-items" className="sr-only">
                        Search tests and packages
                      </label>
                      <Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" aria-hidden="true" />
                      <input
                        id="bk-items"
                        type="search"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder="Search tests and packages"
                        aria-invalid={errors.items ? true : undefined}
                        aria-describedby={errors.items ? "bk-items-error" : undefined}
                        className="min-h-12 w-full rounded-lg border border-line-input bg-surface pl-11 pr-3 text-[0.9375rem] text-fg outline-none placeholder:text-fg-subtle focus:border-focus focus:shadow-focus"
                      />
                    </div>
                    {errors.items ? (
                      <p id="bk-items-error" className="text-sm font-medium text-danger">
                        {errors.items}
                      </p>
                    ) : null}
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-[0.12em] text-fg-subtle">{query.trim() ? "Matches" : "Most booked"}</p>
                      <ul className="mt-2 grid gap-2 sm:grid-cols-2">
                        {results.map((i) => (
                          <li key={i.slug}>
                            <button disabled={rateRequired(i.slug) && !i.rate}
                              type="button"
                              onClick={() => {
                                setSelected((s) => s.includes(i.slug) ? s : [...s, i.slug]);
                                setQuery("");
                                setErrors((e) => ({ ...e, items: "" }));
                              }}
                              className="flex w-full items-center justify-between gap-3 rounded-lg border border-line bg-canvas px-4 py-3 text-left transition-colors hover:border-line-strong hover:bg-surface"
                            >
                              <span className="min-w-0">
                                <span className="block wrap-anywhere font-medium text-fg">{i.name}</span>
                                <span className="block wrap-anywhere text-sm text-fg-subtle">{i.meta}</span>
                              </span>
                              <span className="shrink-0 text-right text-sm font-semibold text-accent"><span className="block text-fg">{i.rate ? inr(i.rate.price_inr) : "Ask Nova"}</span>+ Add</span>
                            </button>
                          </li>
                        ))}
                        {results.length === 0 ? <li className="text-sm text-fg-muted">No match. Try another name, or upload your prescription instead.</li> : null}
                      </ul>
                    </div>
                  </div>
                ) : mode === "prescription" ? (
                  <Field id="bk-file" label="Prescription" required error={errors.file}>
                    <FileDrop
                      id="bk-file"
                      file={file}
                      onChange={(f) => {
                        setFile(f);
                        setErrors((e) => ({ ...e, file: "" }));
                      }}
                      error={errors.file}
                      onError={(m) => {
                        setFileError(m);
                        setErrors((e) => ({ ...e, file: m }));
                      }}
                      maxBytes={5 * 1024 * 1024}
                    />
                  </Field>
                ) : (
                  <Alert tone="info">Choose your visit and preferred time. The lab team will call to discuss your request and confirm pricing.</Alert>
                )}
              </>
            ) : null}

            {step === 1 ? (
              <>
                <fieldset className="grid gap-3 sm:grid-cols-2">
                  <legend className="sr-only">Visit type</legend>
                  {(["lab", "home"] as const).map(option => {
                    const amount = estimate(items.map(i => i.rate), option);
                    const Icon = option === "lab" ? Building2 : Home;
                    return <label key={option} className={cn("flex min-w-0 cursor-pointer flex-col gap-2 rounded-2xl border p-4 focus-within:ring-2 focus-within:ring-primary",
                      visit === option ? "border-primary bg-surface-muted" : "border-line-strong bg-canvas")}>
                      <span className="flex items-center gap-2 font-semibold"><Icon size={19} className="text-accent" aria-hidden />
                        {option === "lab" ? "Visit the lab" : "Home collection"}
                        <input className="ml-auto size-4 shrink-0 accent-primary" type="radio" name="visit" value={option} checked={visit === option}
                          onChange={() => { setVisit(option); setErrors({}); setConsent(false); }} />
                      </span>
                      {amount.total !== null && <strong className="text-2xl tabular-nums">{inr(amount.total)}</strong>}
                      <span className="text-sm text-fg-muted">{option === "home" ? "Free collection in covered areas. No minimum." :
                        amount.discount ? "Save " + inr(amount.discount) + " with the online offer." : offer}</span>
                    </label>;
                  })}
                </fieldset>
                {lab ? <div className="border-t border-line pt-5"><p className="font-semibold">Nova Diagnostics, Vashi</p>
                  <p className="mt-1 text-sm leading-6 text-fg-muted">{siteConfig.address}</p></div> : <>
                <div className="grid gap-5 sm:grid-cols-[12rem_1fr] sm:items-start">
                  <Field id="bk-pincode" label="Pincode" required error={errors.pincode}>
                    <Input
                      id="bk-pincode"
                      inputMode="numeric"
                      maxLength={6}
                      value={address.pincode}
                      onChange={(e) => {
                        setAddress((a) => ({ ...a, pincode: e.target.value.replace(/\D/g, "") }));
                        setErrors((x) => ({ ...x, pincode: "" }));
                      }}
                      aria-invalid={errors.pincode ? true : undefined}
                      aria-describedby={describedBy("bk-pincode", { error: errors.pincode })}
                      className="tabular"
                    />
                  </Field>
                  <div className="sm:pt-8">
                    {/^\d{6}$/.test(address.pincode) ? (
                      area ? (
                        <p className="flex items-center gap-2 text-sm text-success">
                          <CheckCircle2 className="size-4" aria-hidden="true" /> We collect in {area}.
                        </p>
                      ) : (
                        <p className="text-sm text-fg-muted">
                          Not in our regular area yet. You can{" "}
                          <a href={getWhatsappUrl(`Hello Nova Diagnostics, do you collect at pincode ${address.pincode}?`)} className="font-semibold text-accent hover:underline">
                            ask on WhatsApp
                          </a>{" "}
                          or visit the lab in Sector 14, Vashi.
                        </p>
                      )
                    ) : null}
                  </div>
                </div>
                <div className="grid gap-5 sm:grid-cols-2">
                  <TextField clear={clear} id="house" label="Flat or house no." value={address.house} error={errors.house} onChange={(v) => setAddress((a) => ({ ...a, house: v }))} autoComplete="address-line1" />
                  <TextField clear={clear} id="building" label="Building or society" value={address.building} error={errors.building} onChange={(v) => setAddress((a) => ({ ...a, building: v }))} />
                  <TextField clear={clear} id="locality" label="Street, sector or area" value={address.locality} error={errors.locality} onChange={(v) => setAddress((a) => ({ ...a, locality: v }))} autoComplete="address-line2" />
                  <TextField clear={clear} id="landmark" label="Landmark" optional value={address.landmark} onChange={(v) => setAddress((a) => ({ ...a, landmark: v }))} />
                </div>
                </>}
              </>
            ) : null}

            {step === 2 ? (
              <>
                {account ? (
                  <div>
                    <p className="text-sm font-medium text-fg">Who is this for?</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {[
                        { key: "me", label: account.name ? `Me (${account.name.split(" ")[0]})` : "Me" },
                        ...account.family.map((f) => ({ key: f.id, label: `${f.full_name.split(" ")[0]} · ${f.relation}` })),
                        { key: "other", label: "Someone else" },
                      ].map((o) => (
                        <button
                          key={o.key}
                          type="button"
                          aria-pressed={forWho === o.key}
                          onClick={() => pickPerson(o.key)}
                          className={cn(
                            "rounded-full border px-3.5 py-1.5 text-sm transition-colors",
                            forWho === o.key ? "border-primary bg-primary text-fg-inverse" : "border-line-strong bg-canvas text-fg hover:border-ink-300",
                          )}
                        >
                          {o.label}
                        </button>
                      ))}
                    </div>
                    <p className="mt-1.5 text-xs text-fg-subtle">
                      This booking will appear in your account. <a href="/patient/family/" className="font-medium text-accent hover:underline">Manage family</a>
                    </p>
                  </div>
                ) : null}
                <TextField clear={clear} id="name" label="Patient's full name" value={patient.name} error={errors.name} onChange={(v) => setPatient((p) => ({ ...p, name: v }))} autoComplete="name" />
                <div className="grid gap-5 sm:grid-cols-2">
                  <TextField clear={clear} id="age" label="Age (years)" inputMode="numeric" value={patient.age} error={errors.age} onChange={(v) => setPatient((p) => ({ ...p, age: v.replace(/\D/g, "").slice(0, 3) }))} />
                  <Field id="bk-sex" label="Sex" required error={errors.sex}>
                    <PatientSelect
                      id="bk-sex" value={patient.sex} options={["Female", "Male", "Other"]} aria-required
                      onChange={sex => {
                        setPatient(p => ({ ...p, sex }));
                        clear("sex");
                      }}
                      aria-invalid={errors.sex ? true : undefined}
                      aria-describedby={describedBy("bk-sex", { error: errors.sex })}
                    />
                  </Field>
                  <TextField clear={clear} id="mobile" label="Mobile number" inputMode="tel" placeholder="98765 43210" value={patient.mobile} error={errors.mobile} onChange={(v) => setPatient((p) => ({ ...p, mobile: v }))} autoComplete="tel-national" />
                  <TextField clear={clear} id="email" label="Email" optional type="email" value={patient.email} error={errors.email} hint="For your confirmation and report." onChange={(v) => setPatient((p) => ({ ...p, email: v }))} autoComplete="email" />
                </div>
              </>
            ) : null}

            {step === 3 ? (
              <>
                <div>
                  <p id="bk-date-label" className="text-sm font-medium text-fg">
                    Date <span className="text-danger" aria-hidden="true">*</span>
                  </p>
                  <div role="radiogroup" aria-labelledby="bk-date-label" id="bk-date" tabIndex={-1} className="mt-2 grid grid-cols-4 gap-2 sm:grid-cols-7">
                    {days.map((d) => (
                      <button
                        key={d.value}
                        type="button"
                        role="radio"
                        aria-checked={date === d.value}
                        aria-label={`${d.value === now.date ? "Today" : d.weekday} ${d.day}`}
                        onClick={() => {
                          setDate(d.value);
                          setErrors((x) => ({ ...x, date: "" }));
                          if (slot && d.value === now.date && windowStart(slot) <= now.minutes + 90) setSlot("");
                        }}
                        className={cn(
                          "rounded-lg border px-2 py-2.5 text-center transition-colors",
                          date === d.value ? "border-primary bg-surface shadow-[0_0_0_1px_var(--color-primary)]" : "border-line-strong bg-canvas hover:border-ink-300",
                        )}
                      >
                        <span className="block text-xs text-fg-subtle">{d.value === now.date ? "Today" : d.weekday}</span>
                        <span className="block font-semibold text-fg">{d.day}</span>
                      </button>
                    ))}
                  </div>
                  {errors.date ? <p className="mt-1.5 text-sm font-medium text-danger">{errors.date}</p> : null}
                </div>
                <div>
                  <p id="bk-slot-label" className="text-sm font-medium text-fg">
                    Time window <span className="text-danger" aria-hidden="true">*</span>
                  </p>
                  <div role="radiogroup" aria-labelledby="bk-slot-label" id="bk-slot" tabIndex={-1} className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {collectionWindows.map((w) => {
                      const ok = !date || slotAvailable(w);
                      return (
                        <button
                          key={w}
                          type="button"
                          role="radio"
                          aria-checked={slot === w}
                          disabled={!ok}
                          onClick={() => {
                            setSlot(w);
                            setErrors((x) => ({ ...x, slot: "" }));
                          }}
                          className={cn(
                            "rounded-lg border px-3 py-3 text-left text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-40",
                            slot === w ? "border-primary bg-surface font-semibold text-fg shadow-[0_0_0_1px_var(--color-primary)]" : "border-line-strong bg-canvas text-fg hover:border-ink-300",
                          )}
                        >
                          {w}
                          {!ok ? <span className="block text-xs text-fg-subtle">Not available today</span> : null}
                        </button>
                      );
                    })}
                  </div>
                  {errors.slot ? <p className="mt-1.5 text-sm font-medium text-danger">{errors.slot}</p> : null}
                </div>
                {fastingItems.length ? (
                  <Alert tone="warning" title="Fasting needed">
                    {fastingItems.map((i) => i.name).join(", ")} {fastingItems.length === 1 ? "needs" : "need"} fasting ({fastingItems.map((i) => fastingLabel(i.fasting)).join("; ")}). Confirm preparation with Nova before your visit.
                  </Alert>
                ) : null}
              </>
            ) : null}

            {step === 4 ? (
              <>
                <dl className="divide-y divide-line rounded-xl border border-line text-sm">
                  <Row label="Tests" action={() => edit(0)}>
                    {whatLabel}
                  </Row>
                  <Row label="Visit" action={() => edit(1)}>
                    {lab ? "Lab visit" : "Free home collection"} · {fullAddress}
                  </Row>
                  <Row label="Patient" action={() => edit(2)}>
                    {patient.name}, {patient.age} y, {patient.sex} · {normalizeIndianMobile(patient.mobile)}
                    {patient.email ? ` · ${patient.email}` : ""}
                  </Row>
                  <Row label="When" action={() => edit(3)}>
                    {dayLabel?.weekday} {dayLabel?.day}, {slot}
                  </Row>
                </dl>
                <div className="rounded-xl border border-line bg-canvas p-4"><Quote quote={quote} visit={visit} lines />
                  {quote.total === null && <p className="mt-2 text-sm text-fg-muted">Nova will confirm any unpriced items before your visit.</p>}
                </div>
                <Field id="bk-notes" label="Anything we should know?" optional>
                  <Textarea id="bk-notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Building access, preferred language, elderly patient, etc." />
                </Field>
                <div>
                  <Checkbox
                    id="bk-consent"
                    checked={consent}
                    onChange={(e) => {
                      setConsent(e.target.checked);
                      setErrors((x) => ({ ...x, consent: "" }));
                    }}
                    aria-invalid={errors.consent ? true : undefined}
                    aria-describedby={errors.consent ? "bk-consent-error" : undefined}
                    label="Nova Diagnostics may contact me to confirm this booking."
                    description="Your details are used only for this booking and your report."
                  />
                  {errors.consent ? (
                    <p id="bk-consent-error" className="mt-1.5 pl-[1.875rem] text-sm font-medium text-danger">
                      {errors.consent}
                    </p>
                  ) : null}
                </div>
                {submitError ? <Alert tone="danger">{submitError}</Alert> : null}
              </>
            ) : null}
          </div>

          <div className="mt-8 flex flex-col-reverse gap-3 border-t border-line pt-6 sm:flex-row sm:justify-between">
            {step > 0 ? (
              <Button variant="ghost" icon={<ArrowLeft />} onClick={back}>
                Back
              </Button>
            ) : (
              <span />
            )}
            {step < STEPS.length - 1 ? (
              <Button size="lg" trailingIcon={<ArrowRight />} onClick={next}>
                {editing ? "Return to review" : "Continue"}
              </Button>
            ) : (
              <Button size="lg" icon={<CalendarCheck />} loading={submitting} onClick={() => void submit()}>
                {submitting ? "Sending…" : "Send booking request"}
              </Button>
            )}
          </div>
        </div>

        <aside className="flex flex-col gap-4 lg:sticky lg:top-24 lg:self-start">
          <div className="rounded-2xl border border-line bg-surface p-5 shadow-xs">
            <h2 className="text-sm font-semibold text-fg">Your booking</h2>
            <dl className="mt-3 flex flex-col gap-3 text-sm">
              <div>
                <dt className="text-fg-subtle">Tests</dt>
                <dd className="text-fg">{mode === "items" ? (items.length ? items.map((i) => i.name).join(", ") : "None added yet") : whatLabel}</dd>
              </div>
              {!lab && area ? (
                <div>
                  <dt className="text-fg-subtle">Area</dt>
                  <dd className="text-fg">
                    {area} {address.pincode}
                  </dd>
                </div>
              ) : null}
              {dayLabel && slot ? (
                <div>
                  <dt className="text-fg-subtle">When</dt>
                  <dd className="text-fg">
                    {dayLabel.weekday} {dayLabel.day}, {slot}
                  </dd>
                </div>
              ) : null}
            </dl>
            <div className="mt-4 border-t border-line pt-4" aria-live="polite">
              {step === 0 ? quote.total !== null ? <dl className="grid gap-2 text-sm tabular-nums">
                <div className="flex justify-between"><dt>Visit the lab</dt><dd className="font-semibold">{inr(estimate(quote.tests,"lab").total!)}</dd></div>
                <div className="flex justify-between"><dt>Free home collection</dt><dd className="font-semibold">{inr(quote.subtotal)}</dd></div>
              </dl> : <p className="text-sm text-fg-muted">{items.length ? "Nova will confirm unpriced items." : "Free home collection or visit the lab."}</p>
              : <><p className="mb-3 font-semibold">{lab ? "Visit the lab" : "Home collection"}</p>
                {step !== 4 && <Quote quote={quote} visit={visit} />}</>}
            </div>
          </div>
          <div className="rounded-2xl border border-line bg-canvas p-5 text-sm">
            <p className="font-semibold text-fg">Prefer to talk?</p>
            <p className="mt-1 text-fg-muted">Book in a minute on WhatsApp or by phone.</p>
            <div className="mt-3 flex flex-col gap-2">
              <Button href={getWhatsappUrl()} variant="secondary" size="sm" icon={<MessageCircle />}>
                WhatsApp
              </Button>
              <Button href={getCallUrl()} variant="secondary" size="sm" icon={<Phone />}>
                {siteConfig.displayPhone}
              </Button>
            </div>
          </div>
        </aside>
      </div>
    </Shell>
  );
}

/* ---------- Small pieces ---------- */

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="bg-canvas">
      <div className="mx-auto w-full max-w-[1100px] px-4 pb-20 pt-8 sm:px-6 md:pt-12 lg:px-8">{children}</div>
    </div>
  );
}

function StepTitle({ title, text }: { title: string; text: string }) {
  return (
    <div>
      <h1 className="font-display text-display-md font-medium text-fg">{title}</h1>
      <p className="mt-1.5 text-[0.9375rem] text-fg-muted">{text}</p>
    </div>
  );
}

function Row({ label, children, action }: { label: string; children: ReactNode; action?: () => void }) {
  return (
    <div className="grid items-baseline gap-x-3 gap-y-0.5 px-4 py-3 sm:grid-cols-[6rem_minmax(0,1fr)]">
      <dt className="text-fg-subtle">{label}</dt>
      <dd className="flex min-w-0 items-baseline justify-between gap-2 text-fg">
        <span className="min-w-0 wrap-anywhere">{children}</span>
        {action && (
          <button type="button" onClick={action} aria-label={`Edit ${label.toLowerCase()}`}
            className="-my-2 min-h-11 min-w-11 shrink-0 text-sm font-semibold text-accent hover:underline">
            Edit
          </button>
        )}
      </dd>
    </div>
  );
}

function TextField({
  clear,
  id,
  label,
  value,
  onChange,
  error,
  optional,
  hint,
  type = "text",
  inputMode,
  placeholder,
  autoComplete,
}: {
  clear: (key: string) => void;
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  optional?: boolean;
  hint?: string;
  type?: string;
  inputMode?: "text" | "numeric" | "tel" | "email";
  placeholder?: string;
  autoComplete?: string;
}) {
  const fid = `bk-${id}`;
  return (
    <Field id={fid} label={label} required={!optional} optional={optional} hint={hint} error={error}>
      <Input
        id={fid}
        type={type}
        inputMode={inputMode}
        value={value}
        placeholder={placeholder}
        autoComplete={autoComplete}
        onChange={(e) => {
          onChange(e.target.value);
          clear(id);
        }}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(fid, { hint, error })}
      />
    </Field>
  );
}
