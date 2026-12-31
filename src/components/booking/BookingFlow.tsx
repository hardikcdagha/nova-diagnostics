"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { ArrowRight, Building2, Home, CheckCircle2 } from "lucide-react";
import { useVisit } from "@/components/VisitSelection";
import { PatientSelect } from "@/components/forms/PatientSelect";
import { Field, Input, Button } from "@/components/ds";
import { servicePincodes, siteConfig } from "@/config/site";
import { estimate, inr, offer, type VisitMode } from "@/lib/booking";
import { getDirectionsUrl, isValidIndianMobile, normalizeIndianMobile } from "@/lib/utils";
import { matchesCatalogue } from "@/lib/catalogueSearch";
import { overlaps } from "@/lib/overlaps";
import { patientSupabase as db } from "@/lib/supabase/patientClient";
import { ageAt, blankAddress, loadDetails, titleSex, type Details } from "@/components/patient/profile";
import { VerifyProfile } from "../patient/VerifyProfile";
import { useBookingCatalogue } from "./Catalogue";
import { CartLines, CartAction } from "./Cart";
import { Quote } from "./Quote";
import { Windows, when, deadline, type Slot } from "./Windows";

const steps = ["Cart", "Patient", "Collection", "Appointment", "Review"];
const titles = [
  "Your cart",
  "Patient details",
  "Where should we collect?",
  "Choose a time",
  "Review your booking",
];
type Catalogue = ReturnType<typeof useBookingCatalogue>;
type Entry = { name: string; age: string; sex: string; mobile: string; email: string };
type Draft = {
  step: number;
  person: string;
  edits: Partial<Entry>;
  address: typeof blankAddress;
  recordAddress?: string;
  recordPin?: string;
  manualAddress?: boolean;
  visit: VisitMode;
  slot: Slot | null;
  notes: string;
  key: string;
};
type Receipt = Slot & { reference: string; status: string; total: number; visit: VisitMode };

export function BookingFlow() {
  const cart = useVisit();
  const cat = useBookingCatalogue();
  if (cat.error)
    return (
      <section className="checkout">
        <h1>Book a test</h1>
        <p>Prices couldn’t load. Your cart is saved.</p>
        <Button onClick={cat.refresh}>Retry prices</Button>
      </section>
    );
  if (!cat.ready || !cart.ready)
    return (
      <section className="checkout">
        <h1>Book a test</h1>
        <p role="status">Loading your cart…</p>
      </section>
    );
  return (
    <Suspense fallback={<section className="checkout"><h1>Book a test</h1><p role="status">Loading checkout…</p></section>}>
      <Checkout key={cart.owner || "guest"} cat={cat} />
    </Suspense>
  );
}

function Checkout({ cat }: { cat: Catalogue }) {
  const cart = useVisit();
  const router = useRouter();
  const [profile, setProfile] = useState<(Details & { email: string }) | null>(null);
  const [profileError, setProfileError] = useState(false);
  const [q, search] = useState("");
  const [busy, wait] = useState(false);
  const [summary, setSummary] = useState(false);
  const [receipt, finish] = useState<Receipt | null>(null);
  const [error, say] = useState("");
  const [reported, authorize] = useState(false);
  const [consent, agree] = useState(false);
  const [approved, approve] = useState("");
  const [acknowledged, accept] = useState("");
  const [retry, setRetry] = useState(false);
  const [d, set] = useState<Draft>(() => ({
    step: 0,
    visit: "lab",
    person: cart.owner ? "me" : "other",
    edits: {},
    slot: null,
    address: blankAddress,
    notes: "",
    key: crypto.randomUUID(),
    ...cart.draft,
  }));
  const submitted = useRef(false);
  const touched = useRef(false);
  const title = useRef<HTMLHeadingElement>(null);
  const initial = useRef("");
  const params = useSearchParams();
  const [reviewed, review] = useState(() => cart.selected.join(","));
  const signature = cart.selected.join(",");
  const items = cart.selected.map((slug) => cat.bySlug.get(slug));
  const tests = items.map((t) => t?.rate);
  const lab = d.visit === "lab";
  const quote = estimate(tests, d.visit);
  const prices = Object.fromEntries(items.map((t) => [t?.slug, t?.rate?.price_inr || 0]));
  const revised = items.some(
    (t) => t && cart.prices[t.slug] !== undefined && cart.prices[t.slug] !== prices[t.slug],
  );
  const warnings = overlaps(quote.tests);
  const step =
    signature !== reviewed || !quote.total || revised || (warnings.length && approved !== signature)
      ? 0
      : d.step;
  const member = profile?.family.find((m) => m.id === d.person);
  const me = d.person === "me";
  const dob = me ? profile?.dob : member?.date_of_birth;
  const p: Entry = {
    name: (me ? profile?.name : member?.full_name) || "",
    age: ageAt(dob || "", d.slot?.day) || (me ? profile?.recordedAge || "" : ""),
    sex: (me ? profile?.sex : titleSex(member?.sex || "")) || "",
    mobile: (me ? profile?.phone : member?.mobile) || "",
    email: (me ? profile?.email : member?.email) || "",
    ...d.edits,
  };
  // Staff addresses are free text. Keep the original text intact and ask
  // only for the missing PIN. Never use it for someone else's collection.
  const recorded =
    me &&
    profile?.recordedAddress &&
    !d.manualAddress &&
    !d.address.house &&
    !d.address.locality &&
    !d.address.building
      ? profile.recordedAddress
      : "";
  const addressText = d.recordAddress ?? recorded;
  const embeddedPins: string[] = addressText.match(/\b[1-9]\d{5}\b/g) || [];
  const addr = recorded
    ? {
        ...d.address,
        pincode: d.recordPin ?? (d.address.pincode || (embeddedPins.length === 1 ? embeddedPins[0] : "")),
      }
    : d.address;
  const full = lab
    ? siteConfig.address
    : recorded
      ? addressText.trim() + (embeddedPins.includes(addr.pincode) ? "" : ", " + addr.pincode)
      : [addr.house, addr.building, addr.locality, addr.landmark, servicePincodes[addr.pincode], addr.pincode]
          .filter(Boolean)
          .join(", ");
  const missing = [
    p.name.trim().length < 2 && "full name",
    !isValidIndianMobile(p.mobile) && "mobile number",
    !p.age && "age",
    "Male Female Other".split(" ").includes(p.sex) ? false : "sex",
  ].filter(Boolean);
  const pending = cart.owner && !profile && !profileError;
  const valid = !!(
    !pending &&
    !missing.length &&
    /^\d{1,3}$/.test(p.age) &&
    +p.age <= 120 &&
    (!p.email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email)) &&
    (me || d.person === "other" || member)
  );
  const addressOk =
    lab ||
    !!(
      servicePincodes[addr.pincode] &&
      (recorded
        ? addressText.trim().length >= 10 && embeddedPins.every((pin) => pin === addr.pincode)
        : addr.house.trim() && addr.building.trim() && addr.locality.trim())
    );
  const ok =
    step === 0
      ? !!quote.total && (!warnings.length || acknowledged === signature)
      : step === 1
        ? valid
        : step === 2
          ? addressOk
          : step === 4
            ? consent && !!d.slot && valid && addressOk
            : false;
  const results = cat.items
    .filter((t) => t.rate && matchesCatalogue(q, t.slug, t.name, t.rate.code, t.meta))
    .slice(0, 6);
  const owner = cart.owner;
  useEffect(() => {
    if (!owner) return;
    let live = true;
    void (async () => {
      const {
        data: { user },
      } = await db.auth.getUser();
      if (user?.id !== owner) throw Error();
      const data = await loadDetails(user);
      if (live && (await db.auth.getSession()).data.session?.user.id === owner)
        setProfile({ ...data, email: user.email || "" });
    })().catch(() => {
      if (live) setProfileError(true);
    });
    return () => {
      live = false;
    };
  }, [owner]);
  useEffect(() => {
    if (initial.current === params.toString()) return;
    initial.current = params.toString();
    const url = new URL(location.href);
    const mode = url.searchParams.get("visit");
    const pin = url.searchParams.get("pincode");
    const requested = [
      ...url.searchParams.getAll("item"),
      ...(url.searchParams.get("items") || "").split(","),
    ].filter(Boolean);
    if (!mode && !pin && !requested.length && !url.searchParams.has("cart")) return;
    history.replaceState(history.state, "", url.pathname);
    void Promise.resolve().then(async () => {
      finish(null);
      agree(false);
      authorize(false);
      set((old) => ({
        ...old,
        key: crypto.randomUUID(),
        step: 0,
        slot: null,
        visit: pin || mode === "home" ? "home" : mode === "lab" ? "lab" : old.visit,
        address: { ...old.address, pincode: pin || old.address.pincode },
        recordPin: pin || old.recordPin,
      }));
      for (const slug of requested) {
        const item = cat.bySlug.get(slug);
        if (item?.rate) await cart.add(slug, item.rate.price_inr, item.name);
        else say("An item requires a quote. Contact Nova to check the price and preparation.");
      }
    });
  }, [cart, cat, params]);
  useEffect(() => {
    title.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [step, receipt]);
  const persist = cart.save;
  useEffect(() => {
    if (!owner || !touched.current || receipt || busy || step === 0) return;
    const timeout = setTimeout(() => {
      void persist((old) =>
        old.selected.join(",") === signature && old.draft?.key === d.key ? { ...old, draft: d } : old,
      );
    }, 450);
    return () => clearTimeout(timeout);
  }, [owner, receipt, d, busy, persist, signature, step]);
  function change(patch: Partial<Draft>) {
    touched.current = true;
    set((old) => ({ ...old, ...patch, slot: null }));
    agree(false);
    say("");
  }
  function edit(field: keyof Entry, value: string) {
    change({ edits: { ...d.edits, [field]: value } });
    if (field === "email") authorize(false);
  }
  function switchTo(person: string) {
    if (d.person === person) return;
    authorize(false);
    change({
      person,
      edits: {},
      address: blankAddress,
      recordPin: undefined,
      recordAddress: undefined,
      manualAddress: false,
      notes: "",
    });
  }
  async function go(n: number, slot: Slot | null = null, path = "") {
    if (busy || retry) return;
    wait(true);
    say("");
    agree(false);
    const next = { ...d, step: n, slot };
    setSummary(false);
    touched.current = false;
    if (step === 0 && n === 1) {
      approve(signature);
      review(signature);
    }
    let changed = false;
    const saved = await cart.save((old) => {
      if (old.selected.join(",") !== signature) {
        changed = true;
        return old;
      }
      return { ...old, prices, draft: next };
    });
    wait(false);
    if (!saved || changed) return;
    if (path) {
      router.push(path);
      return;
    }
    set(next);
  }
  async function submit() {
    if (!d.slot || !ok || submitted.current || busy) return;
    submitted.current = true;
    wait(true);
    say("");
    const payload = {
      owner: owner || null,
      consent: true,
      family_member_id: member?.id ?? null,
      full_name: p.name.trim(),
      patient_age: Number(p.age),
      patient_sex: p.sex.toLowerCase(),
      mobile: normalizeIndianMobile(p.mobile),
      contact_email: p.email.trim(),
      report_email: reported ? p.email.trim() : "",
      visit_mode: d.visit,
      area_location: lab ? "Nova Diagnostics, Vashi" : servicePincodes[addr.pincode],
      full_address: full,
      pincode: lab ? null : addr.pincode,
      preferred_date: d.slot.day,
      preferred_time_slot: d.slot.label,
      notes: d.notes.trim(),
      items: quote.tests.map(({ code, name, price_inr }) => ({ code, name, price_inr })),
      test_package_required: quote.tests.map((t) => t.name).join(", "),
    };
    try {
      const result = await db.rpc("nova_appointment", {
        action: "submit",
        request_key: d.key,
        window_key: d.slot.id,
        payload,
      });
      let response = result.data;
      if (result.error) {
        const message = result.error.message;
        if (message.includes("ALREADY_SUBMITTED")) {
          say("This booking was already submitted. Check My bookings before starting a new one.");
          return;
        }
        if (message.includes("WINDOW_TAKEN") || message.includes("new visit date")) {
          change({ step: 3 });
          setRetry(false);
          say("That time is no longer available. Choose another time.");
          return;
        }
        if (message.includes("BOOKING_PRICE_CHANGED")) {
          await cart.save((old) => ({ ...old, draft: undefined }));
          cat.refresh();
          return;
        }
        if (result.status >= 400 && result.status < 500) {
          say("Please check your account and patient details and try again. No booking was created.");
          setRetry(false);
          return;
        }
        response = (await db.rpc("nova_appointment", { action: "check", request_key: d.key })).data;
      }
      if (!response?.reference) throw Error();
      finish(response);
      await cart.save((old) => (old.selected.join(",") === signature ? { selected: [], prices: {} } : old));
    } catch {
      setRetry(true);
      say(
        "Connection interrupted. Retry with this same reference to check for a booking before creating one.",
      );
    } finally {
      submitted.current = false;
      wait(false);
    }
  }
  function field(id: keyof Entry, label: string, type = "text") {
    return (
      <Field id={"bk-" + id} label={label} required={id !== "email"} optional={id === "email"}>
        <Input
          id={"bk-" + id}
          type={type}
          autoComplete="off"
          inputMode={id === "age" ? "numeric" : undefined}
          value={p[id]}
          onChange={(e) => edit(id, e.target.value)}
        />
      </Field>
    );
  }
  if (receipt)
    return (
      <section className="checkout">
        <div className="checkout-card">
          <CheckCircle2 className="text-accent" size={36} />
          <h1 tabIndex={-1} ref={title}>
            {receipt.status === "Confirmed"
              ? "Booking confirmed"
              : receipt.status === "New"
                ? "Request received"
                : receipt.status}
          </h1>
          <p>
            Reference <strong className="wrap-anywhere">{receipt.reference}</strong>
          </p>
          {receipt.status === "New" && <p>This is a preferred time. Please wait for Nova to confirm it.</p>}
          <p>
            {p.name} · {when(receipt.day)} · {receipt.label} IST
          </p>
          <p>{full}</p>
          {lab && (
            <a href={getDirectionsUrl()} target="_blank" rel="noreferrer">
              Get directions
            </a>
          )}
          <p>Nothing to pay online.</p>
          <strong>
            {inr(receipt.total)} due {receipt.visit === "lab" ? "at the lab" : "to collection staff"}
          </strong>
          {receipt.instructions && <p>{receipt.instructions}</p>}
          {receipt.cutoff && <p>Changes until {deadline(receipt.cutoff)}.</p>}
          {owner ? (
            <Link className="nova-action" href="/patient/bookings/">
              My bookings
            </Link>
          ) : (
            <p>
              Keep this reference for your visit. <Link href="/contact/">Contact Nova for changes</Link>
            </p>
          )}
        </div>
      </section>
    );

  return (
    <section className="checkout">
      <nav aria-label="Checkout steps">
        {steps.map((label, n) => (
          <button
            key={label}
            type="button"
            disabled={busy || retry || n >= step}
            aria-current={n === step ? "step" : undefined}
            onClick={() => void go(n)}
          >
            <span>{n + 1}</span>
            {label}
          </button>
        ))}
      </nav>
      {step > 0 && step < 4 && (
        <div className="mobile-summary">
          <button aria-expanded={summary} onClick={() => setSummary(!summary)}>
            {summary ? "Hide" : "Show"} {cart.selected.length === 1 ? "item" : "items"} · {inr(quote.total!)}{" "}
            {lab ? "at the lab" : "at home"}
          </button>
          {summary && <Quote quote={quote} visit={d.visit} lines />}
        </div>
      )}
      <div className="checkout-layout">
        <div className="checkout-card">
          <h1 tabIndex={-1} ref={title}>
            {titles[step]}
          </h1>
          {error && <p role="alert">{error}</p>}
          <div key={step} className="checkout-body">
            {step === 0 && (
              <>
                {!cart.selected.length ? (
                  <p>Search for a test or package to get started.</p>
                ) : (
                  <p>
                    {cart.selected.length} {cart.selected.length === 1 ? "item" : "items"} · {offer}
                  </p>
                )}
                <CartLines catalogue={cat} />
                {revised && <p role="alert">A price changed. Check the updated total before continuing.</p>}
                {warnings.length > 0 && (
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={acknowledged === signature}
                      onChange={(e) => accept(e.target.checked ? signature : "")}
                    />
                    I want to keep both and pay for each item.
                  </label>
                )}
                {cart.selected.length > 0 && !quote.total && <p>Remove unavailable items to continue.</p>}
                <Field id="bk-search" label={cart.selected.length ? "Add a test or package" : "Find a test or package"}>
                  <Input
                    id="bk-search"
                    type="search"
                    placeholder="CBC, TFT or HbA1c"
                    value={q}
                    onChange={(e) => search(e.target.value)}
                  />
                </Field>
                {(q || !cart.selected.length) && (
                  <div className="cart-search">
                    {results.map((t) => (
                      <div key={t.slug}>
                        <div>
                          {t.name}
                          <small>{inr(t.rate!.price_inr)}</small>
                        </div>
                        <CartAction slug={t.slug} name={t.name} price={t.rate!.price_inr} />
                      </div>
                    ))}
                    {!results.length && <p>No matches. Check the spelling or ask Nova for a quote.</p>}
                  </div>
                )}
                <div className="inline-actions">
                  <Link href="/tests/">Browse all tests</Link>
                  <Link href="/upload-prescription/">Upload a prescription</Link>
                  <Link href="/packages/">Browse packages</Link>
                </div>
                {!owner && (
                  <p>
                    <Link href="/patient/login/?next=/book/">Sign in</Link> for saved details and online
                    changes, or continue as a guest.
                  </p>
                )}
              </>
            )}
            {step === 1 && (
              <>
                {owner && (
                  <>
                    <div className="choices">
                      {[
                        { id: "me", full_name: "Me" },
                        ...(profile?.family || []),
                        { id: "other", full_name: "Someone else" },
                      ].map((m) => (
                        <button
                          type="button"
                          key={m.id}
                          aria-pressed={m.id === d.person}
                          onClick={() => switchTo(m.id)}
                        >
                          {m.full_name}
                        </button>
                      ))}
                    </div>
                    {pending ? (
                      <p role="status">Loading saved details…</p>
                    ) : profileError || profile?.failed ? (
                      <p role="alert">
                        Some details couldn’t load. Check the fields below or refresh to retry.
                      </p>
                    ) : me && missing.length > 0 && profile?.linkState === "linked" ? (
                      <p>
                        Complete your {missing.join(", ")} here or save them in your profile for next time.
                      </p>
                    ) : null}
                    {me && profile && !profile.failed && (
                      <VerifyProfile
                        state={profile.linkState}
                        email={profile.email}
                        checkout
                        onChange={async () => {
                          const {
                            data: { user },
                          } = await db.auth.getUser();
                          if (!user || user.id !== owner) throw Error("Account changed");
                          const refreshed = await loadDetails(user);
                          if ((await db.auth.getSession()).data.session?.user.id !== owner)
                            throw Error("Account changed");
                          setProfile({ ...refreshed, email: user.email || "" });
                          if (refreshed.linkState === "linked") {
                            set((old) =>
                              old.person !== "me"
                                ? old
                                : {
                                    ...old,
                                    edits: Object.fromEntries(
                                      Object.entries(old.edits).filter(([, v]) => v?.trim()),
                                    ),
                                  },
                            );
                          }
                        }}
                      />
                    )}
                    {d.person !== "other" && !me && !pending && !member && (
                      <p role="alert">This family member is no longer saved. Choose another patient.</p>
                    )}
                    <div className="inline-actions">
                      <button onClick={() => void go(1, null, "/patient/profile/")}>Edit profile</button>
                      <button onClick={() => void go(1, null, "/patient/family/")}>Manage family</button>
                    </div>
                  </>
                )}
                {field("name", "Patient’s full name")}
                <div className="checkout-fields">
                  {field("age", "Age in years")}
                  <Field id="bk-sex" label="Sex" required>
                    <PatientSelect
                      id="bk-sex"
                      value={p.sex}
                      onChange={(v) => edit("sex", v)}
                      options={["Female", "Male", "Other"]}
                    />
                  </Field>
                </div>
                {me && profile?.recordedAge && d.edits.age === undefined && (
                  <small>
                    {profile.recordedDay ? "Age from your lab record" : "Saved age"}
                    {profile.recordedDay
                      ? " · " + when(profile.recordedDay) + " " + profile.recordedDay.slice(0, 4)
                      : ""}
                    . Check your age before continuing.
                  </small>
                )}
                {dob && d.edits.age === undefined && (
                  <small>Age is calculated from the saved date of birth for the appointment date.</small>
                )}
                {p.age && (!/^\d{1,3}$/.test(p.age) || +p.age > 120) && (
                  <p role="alert">Enter an age from 0 to 120.</p>
                )}
                <div className="checkout-fields">
                  {field("mobile", "Mobile number", "tel")}
                  {field("email", "Booking email", "email")}
                </div>
                {p.mobile && !isValidIndianMobile(p.mobile) && (
                  <p role="alert">Enter a valid Indian mobile number.</p>
                )}
                {p.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email) && (
                  <p role="alert">Check your email address.</p>
                )}
                <p>Changes here apply only to this booking.</p>
              </>
            )}
            {step === 2 && (
              <>
                <div className="choices methods">
                  {(["lab", "home"] as const).map((v) => (
                    <button key={v} aria-pressed={d.visit === v} onClick={() => change({ visit: v })}>
                      {v === "lab" ? <Building2 /> : <Home />}
                      <strong>{v === "lab" ? "Visit the lab" : "Home collection"}</strong>
                      <span>
                        {inr(estimate(tests, v).total!)} · {v === "lab" ? "Pay at Nova" : "Free collection"}
                      </span>
                    </button>
                  ))}
                </div>
                {lab ? (
                  <>
                    <p>{siteConfig.address}</p>
                    <p>{siteConfig.timings}</p>
                    <a href={getDirectionsUrl()} target="_blank" rel="noreferrer">
                      Get directions
                    </a>
                  </>
                ) : (
                  <>
                    {profile?.addresses.length ? (
                      <div className="choices">
                        {profile.addresses.map((a) => (
                          <button
                            key={a.id}
                            aria-pressed={addr === a}
                            onClick={() =>
                              change({
                                address: a,
                                manualAddress: true,
                                recordAddress: undefined,
                                recordPin: undefined,
                              })
                            }
                          >
                            {a.label} · {a.house}, {a.locality}
                          </button>
                        ))}
                      </div>
                    ) : null}
                    {recorded ? (
                      <>
                        <Field
                          id="bk-record-address"
                          label="Collection address from your lab record"
                          required
                        >
                          <textarea
                            id="bk-record-address"
                            rows={3}
                            value={addressText}
                            onChange={(e) => change({ recordAddress: e.target.value })}
                          />
                        </Field>
                        <small>Check the flat, building and street before continuing.</small>
                        <Field id="bk-pincode" label="Pincode" required>
                          <Input
                            id="bk-pincode"
                            inputMode="numeric"
                            value={addr.pincode}
                            onChange={(e) => change({ recordPin: e.target.value })}
                          />
                        </Field>
                        {embeddedPins.some((pin) => pin !== addr.pincode) && (
                          <p role="alert">Check that the address and pincode match.</p>
                        )}
                        <button
                          type="button"
                          className="text-accent text-left"
                          onClick={() =>
                            change({
                              manualAddress: true,
                              recordAddress: undefined,
                              recordPin: undefined,
                              address: blankAddress,
                            })
                          }
                        >
                          Use a different address
                        </button>
                      </>
                    ) : (
                      <div className="checkout-fields">
                        {(["pincode", "house", "building", "locality", "landmark"] as const).map((k, i) => (
                          <Field
                            key={k}
                            id={"bk-" + k}
                            label={
                              [
                                "Pincode",
                                "Flat or house",
                                "Building or society",
                                "Street or sector",
                                "Landmark",
                              ][i]
                            }
                            required={k !== "landmark"}
                            optional={k === "landmark"}
                          >
                            <Input
                              id={"bk-" + k}
                              inputMode={i === 0 ? "numeric" : undefined}
                              value={addr[k] || ""}
                              onChange={(e) => change({ address: { ...addr, [k]: e.target.value } })}
                            />
                          </Field>
                        ))}
                      </div>
                    )}
                    {addr.pincode && (
                      <p role="status">
                        {servicePincodes[addr.pincode]
                          ? "Free collection in " + servicePincodes[addr.pincode]
                          : "Enter a covered pincode or choose a lab visit."}
                      </p>
                    )}
                    {owner && (
                      <button
                        className="text-accent text-left"
                        onClick={() => void go(2, null, "/patient/addresses/")}
                      >
                        Manage saved addresses
                      </button>
                    )}
                  </>
                )}
              </>
            )}
            {step === 3 && (
              <Windows
                mode={d.visit}
                pin={lab ? "" : addr.pincode}
                codes={quote.tests.map((t) => t.code)}
                pick={(slot) => void go(4, slot)}
              />
            )}
            {step === 4 && d.slot && (
              <>
                <div className="review-block">
                  <div className="inline-actions">
                    {["Cart", "Patient", "Collection", "Time"].map((item, i) => (
                      <button key={item} disabled={busy || retry} onClick={() => void go(i)}>
                        Edit {item.toLowerCase()}
                      </button>
                    ))}
                  </div>
                  <strong>
                    {p.name} · {p.age} years · {p.sex}
                  </strong>
                  <p>
                    {p.mobile}
                    {p.email && " · " + p.email}
                  </p>
                  <p>
                    {lab ? "Lab visit" : "Home collection"} · {full}
                  </p>
                  <strong>
                    {d.slot.id ? "Appointment" : "Requested time"} · {when(d.slot.day)} · {d.slot.label} IST
                  </strong>
                  {!d.slot.id && <p>This request needs confirmation from Nova.</p>}
                  {d.slot.cutoff && <p>Changes until {deadline(d.slot.cutoff)}</p>}
                  {d.slot.instructions && <p>{d.slot.instructions}</p>}
                </div>
                <Quote quote={quote} visit={d.visit} lines />
                <p>Nothing to pay online.</p>
                {!valid && (
                  <p role="alert">
                    {pending ? "Checking patient details…" : "Return to Patient and complete your details."}
                  </p>
                )}
                <Field id="bk-notes" label="Notes for Nova" optional>
                  <Input
                    id="bk-notes"
                    value={d.notes}
                    maxLength={700}
                    disabled={busy || retry}
                    onChange={(e) => {
                      touched.current = true;
                      set({ ...d, notes: e.target.value });
                    }}
                  />
                </Field>
                {p.email && (
                  <label className="check">
                    <input
                      type="checkbox"
                      disabled={busy || retry}
                      checked={reported}
                      onChange={(e) => authorize(e.target.checked)}
                    />
                    I authorise Nova to send this patient’s report to {p.email}.
                  </label>
                )}
                {!reported && <p>No report email selected. Arrange report collection with the lab.</p>}
                <p>Nova sends your booking details, including the tests and any collection address, to authorised lab staff through WhatsApp.</p>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={consent}
                    disabled={busy || retry}
                    onChange={(e) => agree(e.target.checked)}
                  />
                  I’ve checked the patient, tests and amount. I have permission to book and to share these
                  details with Nova.
                </label>
              </>
            )}
          </div>
          <div className="checkout-actions">
            {step > 0 && (
              <button disabled={busy || retry} onClick={() => void go(step - 1)}>
                Back
              </button>
            )}
            {step !== 3 && (
              <Button disabled={busy || !ok} onClick={() => (step === 4 ? void submit() : void go(step + 1))}>
                {busy
                  ? "Saving…"
                  : step === 4
                    ? retry
                      ? "Retry safely"
                      : d.slot?.id
                        ? lab
                          ? "Confirm lab booking"
                          : "Confirm home collection"
                        : "Send time request"
                    : "Continue"}
                <ArrowRight size={17} />
              </Button>
            )}
          </div>
        </div>
        <aside>
          {step > 0 && step < 4 && (
            <div className="checkout-card checkout-summary">
              <strong>{step === 1 ? "Your selection" : lab ? "Visit the lab" : "Free home collection"}</strong>
              <Quote quote={quote} visit={d.visit} lines />
              <button disabled={busy || retry} className="text-left text-accent" onClick={() => void go(0)}>
                Edit cart
              </button>
            </div>
          )}
          <details className="checkout-help">
            <summary>Need help?</summary>
            <p>Pay at Nova or directly to the collector. No online payment.</p>
            <Link href="/contact/">Contact Nova</Link>
          </details>
        </aside>
      </div>
    </section>
  );
}
