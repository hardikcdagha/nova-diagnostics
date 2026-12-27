"use client";

import { labSavings, type BookingQuote } from "@/lib/booking";

import { Suspense, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { CheckCircle2, ClipboardList, FileText, FlaskConical, Printer, RotateCcw, Search, UserPlus, X } from "lucide-react";
import { Alert, Badge, Button, Card, EmptyState, Field, Input, Select, Skeleton, describedBy, useFeedback } from "@/components/ds";
import { addPayment, changeLabNo, changeOrderTests, LabNoTaken, labNoProblem, linkPatient, loadDoctorTestRates, loadMaster, loadVisit, peekLabNo, refreshRanges, registerVisit, registerVisitAs, saveDoctor, updateVisit, type DoctorTestRates, type Master, type RegisterInput, type VisitBundle } from "@/lib/lab/api";
import { buildBillPdf } from "@/lib/lab/billPdf";
import { cutPctFor, missingRate, referralFee, type DoctorTestPct, type FeeLine } from "@/lib/lab/referral";
import { rupees } from "@/lib/lab/logic";
import { testMatches } from "@/lib/lab/testSearch";
import { PAYMENT_MODES, type LabTest, type LabVisit, type PaymentMode } from "@/lib/lab/types";
import { staffSupabase } from "@/lib/supabase/staffClient";
import { todayIST } from "@/lib/staff";
import { formatDateOnly } from "@/lib/format";
import { isValidIndianMobile, normalizeIndianMobile } from "@/lib/utils";
import { SampleLabelsButton } from "@/components/lab/SampleLabels";
import { LabNoBox } from "@/components/lab/LabNoBox";
import { ReferrerPicker, WALK_IN } from "@/components/lab/ReferrerPicker";
import { countText, doctorName, loadOtherSources, loadPerson, CURRENT_CHART, currentContact, type PatientRecord, onlinePerson, mergeQuick, normName, patientName, sexFromTitle, stripTitle, titleYears, withTitle, type QuickPerson } from "@/lib/lab/people";
import { useStaff } from "@/components/admin/AdminLayoutShell";
import { openPage } from "@/lib/lab/openPage";

type Sex = "female" | "male" | "other";

/**
 * A test on this order. `price` is what this order charges for it: the Test catalogue price
 * unless staff changed it on the bill (`typed` holds what they typed). The change is saved on
 * the order's own line only; the catalogue and other orders keep their price.
 */
type Picked = { test: LabTest; price: number; typed?: string };
type Done = { edited: boolean; visit_id: string; lab_no: string; bill_no: string; total: number; paid: number; mode: PaymentMode; snapshot: Snapshot; ageY: number | null; ageM: number | null; ageD: number | null };
/** An order made with "Create and next patient", listed at the top so its labels can still be printed. */
type Recent = { visit_id: string; lab_no: string; name: string; age_years: number | null; age_months: number | null; age_days: number | null; sex: string; tests: Array<{ test_id: string; test_name: string }>; at: string };
/**
 * An order opened from "Edit details": this page filled in with it, saving to the same order.
 * `person` is whose details were filled in (the order's own patient, or one picked since).
 */
type Editing = { bundle: VisitBundle; doctor: string; person: Person; start: string };
type Person = { patientId: string | null; name: string; dob: string; mobile: string; email: string; address: string; sex: string; age: string };
type Snapshot = { name: string; age: string; sex: string; mobile: string; doctor: string; tests: Picked[]; subtotal: number; discount: number; billTo: string };

/**
 * Age in years from the birthdate. Under a year, months and days are kept
 * too (not shown) so a baby gets the right normal ranges.
 */
function ageFromDob(dob: string, today: string) {
  const [by, bm, bd] = dob.split("-").map(Number);
  const [ty, tm, td] = today.split("-").map(Number);
  if (!by || !bm || !bd) return null;
  let y = ty - by;
  let m = tm - bm;
  let d = td - bd;
  if (d < 0) {
    m -= 1;
    const lastDay = new Date(Date.UTC(ty, tm - 1, 0)).getUTCDate();
    // If the birth day was the 31st, the previous month may have ended earlier.
    d = td + lastDay - Math.min(bd, lastDay);
  }
  if (m < 0) {
    y -= 1;
    m += 12;
  }
  if (y < 0 || y > 130) return null;
  if (y >= 1) return { years: String(y), months: "", days: "" };
  return { years: "0", months: m ? String(m) : "", days: String(d) };
}

const ageOf = (x: { years: string; months: string; days: string }) => [x.years, x.months, x.days].join("|");
const paidOn = (b: VisitBundle) => b.payments.reduce((s, x) => s + Number(x.amount_inr), 0);
/** To the paisa. */
const money = (n: number) => Math.round(n * 100) / 100;

/** One or two letters different ("Sneha", "Snehal"): a name corrected, not another person's. */
function nearlySame(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 2) return false;
  let row = [...b].map((_, i) => i + 1);
  for (let i = 0; i < a.length; i++) {
    let corner = i;
    let left = i + 1;
    row = row.map((up, j) => {
      const n = Math.min(up + 1, left + 1, corner + (a[i] === b[j] ? 0 : 1));
      corner = up;
      left = n;
      return n;
    });
  }
  return (row[row.length - 1] ?? a.length) <= 2;
}

/** What would be saved, to tell whether anything was changed. */
const filledIn = (p: typeof blank, picked: Picked[], discount: string, note: string, date: string | null) =>
  JSON.stringify([p, picked.map((x) => [x.test.id, x.price]), Number(discount) || 0, note, date]);

/** Whole years for the patient's title (Master / Miss for children): the age typed, else from the birthdate. */
function ageForTitle(x: { years: string; months: string; days: string; dob: string }) {
  const typed = titleYears(x.years, x.months, x.days);
  if (typed != null || !x.dob) return typed;
  const d = ageFromDob(x.dob, todayIST());
  return d ? titleYears(d.years, d.months, d.days) : null;
}

/**
 * Once a patient's details are filled in from the address bar (?from=, ?patient=,
 * ?name=, ?home=, ?edit=), drop them from it, so Back or refresh opens a fresh form
 * instead of filling in the same patient again.
 */
function clearPrefillUrl() {
  // null, as in the Next docs, so the router notices the change. Passing the router's own saved
  // state made it skip the update and keep the old patient's address for the next New order.
  if (window.location.search || window.location.hash.startsWith("#portal=")) {
    window.history.replaceState(null, "", window.location.pathname);
  }
}

const GROUP_ORDER = ["Haematology", "Biochemistry", "Immunology", "Serology", "Clinical pathology"];

const blank = { name: "", dob: "", years: "", months: "", days: "", sex: "" as Sex | "", mobile: "", email: "", address: "", doctor: "", notes: "" };

// The patient to start from comes in the address (?from=, ?name=, ?patient=, ?portal=, ?home=, or ?edit= for an order). Next remembers
// the address a page was first loaded with, and when that held a patient it reopened the same patient
// on every later New order click. So: read the address with useSearchParams (Next then knows the page
// depends on it), clear it in a way the router sees, open picked patients without a full reload, and
// when the page is loaded fresh with a patient in the address (a new tab), keep the patient for a moment
// and load the plain address instead.
const PREFILL = /[?&](edit|from|name|mobile|patient|portal|home|sex|age|dob|address)=/;
const STASH = "nova-new-order-prefill";

function readArrival() {
  if (typeof window === "undefined") return { reload: false, first: "", stash: null as string | null };
  // An online suggestion opens a clean register document. Its fragment
  // stays in this tab and clears as soon as the staff lookup settles.
  if (!window.location.search && /^#portal=[0-9a-f-]{36}$/i.test(window.location.hash)) {
    return { reload: false, first: "", stash: window.location.hash.slice(1) };
  }
  const doc = performance.getEntriesByType("navigation")[0];
  const first = doc ? new URL(doc.name).search : "";
  const reload = PREFILL.test(first) && first === window.location.search;
  return { reload, first, stash: reload ? null : sessionStorage.getItem(STASH) };
}

export default function LabRegisterPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full" />}>
      <LabRegisterForm />
    </Suspense>
  );
}

function LabRegisterForm() {
  const { toast, confirm } = useFeedback();
  const { canEdit } = useStaff();
  // Doctor's referral fee: worked out from their rate unless an admin types an amount.
  const [feeTyped, setFeeTyped] = useState<string | null>(null);
  // Each doctor's own cut on particular tests (Referring doctors), fetched again when the doctor is picked.
  // No entry yet = still loading; status "error" = couldn't load, so no fee is worked out from a guess.
  const [ownCuts, setOwnCuts] = useState<Map<string, { cuts: DoctorTestPct; status: DoctorTestRates["status"] }>>(new Map());
  const router = useRouter();
  const urlSearch = useSearchParams();
  const [arrival] = useState(readArrival);
  const [stash, setStash] = useState(arrival.stash);
  useEffect(() => {
    if (arrival.reload) {
      sessionStorage.setItem(STASH, arrival.first);
      window.location.replace(window.location.pathname);
    } else sessionStorage.removeItem(STASH);
  }, [arrival]);
  const search = useMemo(
    () => (arrival.reload ? new URLSearchParams() : stash !== null && !urlSearch.toString() ? new URLSearchParams(stash) : urlSearch),
    [arrival.reload, stash, urlSearch],
  );
  const [master, setMaster] = useState<Master | null>(null);
  const [loadError, setLoadError] = useState("");
  const [p, setP] = useState(blank);
  // True while the sex was filled in from a title in the name (so a later title can change it).
  const [sexFromName, setSexFromName] = useState(false);
  // True while the title in the name (Mr. / Mrs. / Miss / Master) was put there from the sex, so it follows the sex and age.
  const [autoTitle, setAutoTitle] = useState(false);
  const [onlineProfile, setOnlineProfile] = useState<{ id: string; name: string; email: string; mobile: string } | null>(null);
  const [patientId, setPatientId] = useState<string | null>(null);
  // Earlier patients with the mobile being typed (a family can share one number).
  const [mobileHits, setMobileHits] = useState<QuickPerson[]>([]);
  const [mobileTyped, setMobileTyped] = useState(false);
  const [mobileActive, setMobileActive] = useState(-1);
  // Existing patients matching the typed name (Nova Lab orders, uploaded reports, patient records).
  const [nameHits, setNameHits] = useState<QuickPerson[]>([]);
  const [nameTyped, setNameTyped] = useState(false);
  const [nameActive, setNameActive] = useState(-1);
  const [priceListId, setPriceListId] = useState("");
  const [onlineLab, setOnlineLab] = useState(false);
  const [bookingWarning, setBookingWarning] = useState("");
  const [homeId, setHomeId] = useState<string | null>(null);
  // An earlier date for the order and its report; null is today, so a form left open overnight never keeps yesterday's date.
  const [orderDate, setOrderDate] = useState<string | null>(null);
  const [picked, setPicked] = useState<Picked[]>([]);
  const [q, setQ] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const [discount, setDiscount] = useState("");
  const [discountNote, setDiscountNote] = useState("");
  const [payAmount, setPayAmount] = useState<string | null>(null);
  const [mode, setMode] = useState<PaymentMode>("cash");
  const [reference, setReference] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [done, setDone] = useState<Done | null>(null);
  // Orders made back to back on this page, newest first.
  const [recent, setRecent] = useState<Recent[]>([]);
  const searchRef = useRef<HTMLInputElement>(null);
  // The order being changed (?edit=<order id>), or null for a new one.
  const [editing, setEditing] = useState<Editing | null>(null);
  const editId = search.get("edit");
  // The name was changed by hand: staff said whether it is still the same patient (null: they haven't).
  const [samePatient, setSamePatient] = useState<boolean | null>(null);
  // The lab number this order would get, for the referrer it was read for; null until known (or the database update isn't applied).
  const [nextNo, setNextNo] = useState<{ doctorId: string | null; labNo: string } | null>(null);
  const [labNo, setLabNo] = useState<string | null>(null);
  const [labNoError, setLabNoError] = useState("");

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

  // An earlier order may not have everything (it was made before the birthdate or address
  // was saved), so fill any gaps from the patient's own record and reports.
  const fillGaps = async (name: string, mobile: string | null, patientId: string | null) => {
    const m = (mobile ?? "").replace(/\D/g, "").slice(-10);
    const [rec, reps] = await Promise.all([
      patientId
        ? staffSupabase.from("patients").select("full_name, date_of_birth, age, gender, email").eq("id", patientId).maybeSingle()
        : m
          ? staffSupabase.from("patients").select("full_name, date_of_birth, age, gender, email").eq("mobile", m).limit(5)
          : Promise.resolve({ data: null }),
      m || patientId
        ? staffSupabase
            .from("reports")
            .select("patient_name, patient_address, patient_dob, patient_sex, patient_age, patient_email")
            .or([patientId ? `patient_id.eq.${patientId}` : "", m ? `patient_mobile.eq.${m}` : ""].filter(Boolean).join(","))
            .order("created_at", { ascending: false })
            .limit(30)
        : Promise.resolve({ data: null }),
    ]);
    type Rec = { full_name: string; date_of_birth: string | null; age: number | null; gender: string | null; email: string | null };
    type Rep = { patient_name: string; patient_address: string | null; patient_dob: string | null; patient_sex: string | null; patient_age: number | null; patient_email: string | null };
    const recs = (Array.isArray(rec.data) ? rec.data : rec.data ? [rec.data] : []) as Rec[];
    const own = recs.find((r) => normName(r.full_name) === normName(name)) ?? null;
    const ownReps = ((reps.data ?? []) as Rep[]).filter((r) => normName(r.patient_name) === normName(name));
    const fromReps = <K extends keyof Rep>(k: K) => ownReps.find((r) => r[k] != null && r[k] !== "")?.[k] ?? null;
    const dob = own?.date_of_birth ?? (fromReps("patient_dob") as string | null);
    const address = fromReps("patient_address") as string | null;
    const sex = own?.gender ?? (fromReps("patient_sex") as string | null);
    const age = own?.age ?? (fromReps("patient_age") as number | null);
    const email = own?.email ?? (fromReps("patient_email") as string | null);
    setP((x) => ({
      ...x,
      dob: x.dob || dob || "",
      address: x.address || address || "",
      sex: (x.sex || (sex === "female" || sex === "male" || sex === "other" ? sex : "")) as Sex | "",
      years: x.years || (age != null ? String(age) : ""),
      email: x.email || email || "",
    }));
  };

  // Wait for the exact suggestion before allowing edits. A portal ID must
  // never be passed to the clinical patient register as a patient ID.
  const portal = !editId && !search.has("from") && !search.has("patient") && !search.has("home")
    ? search.get("portal") : null;
  useEffect(() => {
    if (!portal) return;
    let stale = false;
    void onlinePerson(portal).then((person) => {
      if (stale) return;
      setPatientId(null);
      setOnlineProfile({ id: portal, name: person.name, email: person.email, mobile: person.mobile });
      setNameTyped(false);
      setMobileTyped(false);
      setP((x) => ({
        ...x, name: person.name, mobile: person.mobile, email: person.email, dob: person.dob,
        sex: (["female", "male", "other"].includes(person.sex) ? person.sex : "") as Sex | "",
        ...(ageFromDob(person.dob, todayIST()) ?? { years: person.years, months: "", days: "" }),
        address: person.address, doctor: "",
      }));
      setStash(null);
      clearPrefillUrl();
    }).catch(() => {
      if (stale) return;
      setStash(null);
      clearPrefillUrl();
      toast({ tone: "danger", title: "Couldn’t load the online profile", description: "Search for the patient again." });
    });
    return () => { stale = true; };
  }, [portal, toast]);

  // Repeat patient: /admin/lab/register/?from=<earlier visit id> fills in their details.
  useEffect(() => {
    const from = search.get("from");
    if (!from) return;
    void (async () => {
      const cols = `patient_id, patient_name, age_years, age_months, age_days, sex, mobile, email, address, doctor_name, ${CURRENT_CHART}`;
      // The birthdate column exists once its migration is applied; fall back without it.
      let res = await staffSupabase.from("lab_visits").select(`${cols}, date_of_birth`).eq("id", from).maybeSingle();
      if (res.error) res = await staffSupabase.from("lab_visits").select(cols).eq("id", from).maybeSingle();
      const data = res.data;
      if (!data) return;
      const v = data as unknown as Record<string, string | number | null>;
      const { mobile } = currentContact((data as unknown as {current_chart?: PatientRecord}).current_chart, v.patient_id as string, String(v.patient_name), v.mobile as string, v.date_of_birth as string, v.sex as string);
      setPatientId((v.patient_id as string) ?? null);
      setP((x) => ({
        ...x,
        name: String(v.patient_name ?? ""),
        dob: v.date_of_birth ? String(v.date_of_birth) : "",
        years: v.age_years != null ? String(v.age_years) : "",
        months: v.age_months != null ? String(v.age_months) : "",
        days: v.age_days != null ? String(v.age_days) : "",
        sex: (["female", "male", "other"].includes(String(v.sex)) ? v.sex : "") as Sex | "",
        mobile: mobile ?? "",
        email: String(v.email ?? ""),
        address: String(v.address ?? ""),
        // The referrer belongs to each order, so a repeat patient starts as walk-in again.
        doctor: "",
      }));
      clearPrefillUrl();
      await fillGaps(String(v.patient_name ?? ""), mobile, (v.patient_id as string) ?? null);
    })();
  }, [search]);

  // From the New order popup: ?name= or ?mobile= for a new patient, ?patient=<account id> for a patient account.
  useEffect(() => {
    const qs = search;
    const name = qs.get("name")?.trim();
    const mobile = qs.get("mobile")?.replace(/\D/g, "");
    const account = qs.get("patient");
    void (async () => {
      const sex = qs.get("sex");
      const age = qs.get("age")?.replace(/\D/g, "");
      const dob = qs.get("dob");
      const address = qs.get("address");
      if (name || mobile || sex || age || dob || address) {
        setP((x) => ({
          ...x,
          name: name ?? x.name,
          mobile: mobile ?? x.mobile,
          sex: (sex === "female" || sex === "male" || sex === "other" ? sex : x.sex) as Sex | "",
          years: age || x.years,
          dob: dob && /^\d{4}-\d{2}-\d{2}$/.test(dob) ? dob : x.dob,
          address: address ?? x.address,
        }));
        if (!account) clearPrefillUrl();
      }
      if (!account) return;
      const [rec, reps] = await Promise.all([
        staffSupabase.from("patients").select("id, full_name, age, gender, mobile, email, date_of_birth").eq("id", account).maybeSingle(),
        // Address (and birthdate, gender, age when the record has none) are kept on the patient's reports.
        staffSupabase.from("reports").select("patient_name, patient_address, patient_dob, patient_sex, patient_age").eq("patient_id", account).order("created_at", { ascending: false }).limit(20),
      ]);
      clearPrefillUrl();
      if (!rec.data) return;
      const a = rec.data as { id: string; full_name: string; age: number | null; gender: string | null; mobile: string | null; email: string | null; date_of_birth: string | null };
      // Only this person's reports (a record can also hold a relative's on a shared family mobile).
      const own = ((reps.data ?? []) as Array<{ patient_name: string; patient_address: string | null; patient_dob: string | null; patient_sex: string | null; patient_age: number | null }>).filter(
        (r) => normName(r.patient_name) === normName(a.full_name),
      );
      const pick = <K extends keyof (typeof own)[number]>(k: K) => own.find((r) => r[k] != null && r[k] !== "")?.[k] ?? null;
      const gender = a.gender ?? pick("patient_sex");
      const years = a.age ?? pick("patient_age");
      setPatientId(a.id);
      setP((x) => ({
        ...x,
        name: a.full_name,
        dob: a.date_of_birth ?? (pick("patient_dob") as string | null) ?? x.dob,
        years: years != null ? String(years) : x.years,
        sex: (["female", "male", "other"].includes(String(gender)) ? gender : x.sex) as Sex | "",
        mobile: a.mobile ?? x.mobile,
        email: a.email ?? x.email,
        address: (pick("patient_address") as string | null) ?? x.address,
      }));
    })();
  }, [search]);

  // Edit details on an order: /admin/lab/register/?edit=<order id> opens it here, filled in.
  useEffect(() => {
    if (!editId) return;
    let stale = false;
    void (async () => {
      try {
        const bundle = await loadVisit(editId);
        const v = bundle.visit;
        const lines = bundle.tests.filter((t) => t.status !== "cancelled");
        const [tests, doctor] = await Promise.all([
          staffSupabase.from("lab_tests").select("*").in("id", lines.map((t) => t.test_id)),
          v.doctor_id ? staffSupabase.from("lab_doctors").select("name").eq("id", v.doctor_id).maybeSingle() : Promise.resolve({ data: null, error: null }),
        ]);
        if (tests.error || doctor.error) throw new Error("Couldn't load this order. Check your connection and reload the page.");
        if (stale) return;
        const byId = new Map((tests.data as LabTest[]).map((t) => [t.id, t]));
        const list: Picked[] = [];
        for (const t of lines) {
          const test = byId.get(t.test_id);
          if (!test) throw new Error(`${t.test_name} is no longer in the test master, so this order can't be opened here.`);
          const price = Number(t.price_inr);
          if (!list.some((x) => x.test.id === test.id)) list.push({ test, price, ...(price !== Number(test.price_inr) ? { typed: String(price) } : {}) });
        }
        const text = (x: string | number | null | undefined) => (x == null ? "" : String(x));
        const filled = {
          name: v.patient_name,
          dob: text(v.date_of_birth),
          years: text(v.age_years),
          months: text(v.age_months),
          days: text(v.age_days),
          sex: v.sex as Sex,
          mobile: text(v.mobile),
          email: text(v.email),
          address: text(v.address),
          doctor: text((doctor.data as { name: string } | null)?.name ?? v.doctor_name),
          notes: text(v.clinical_notes),
        };
        const off = Number(bundle.invoice?.discount_inr ?? 0);
        const discountText = off ? String(off) : "";
        const note = text(bundle.invoice?.discount_note);
        setP(filled);
        // "Mrs." and Female: a name typed over it with "Mr." changes the sex too.
        setSexFromName(sexFromTitle(filled.name) === filled.sex);
        setPatientId(v.patient_id);
        setPicked(list);
        setDiscount(discountText);
        setDiscountNote(note);
        setOrderDate(v.visit_date);
        setEditing({
          bundle,
          doctor: filled.doctor,
          person: { patientId: v.patient_id, name: filled.name, dob: filled.dob, mobile: filled.mobile, email: filled.email, address: filled.address, sex: filled.sex, age: ageOf(filled) },
          start: filledIn(filled, list, discountText, note, v.visit_date),
        });
        setStash(null);
        clearPrefillUrl();
      } catch (e) {
        if (!stale) setLoadError(e instanceof Error ? e.message : "Couldn't load this order.");
      }
    })();
    return () => {
      stale = true;
    };
  }, [editId]);

  // The original inbox URL handles both kinds of booking: /admin/lab/register/?home=<id>
  useEffect(() => {
    const id = search.get("home");
    if (!id || !master || editId) return;
    let active = true;
    void (async () => {
      const { data } = await staffSupabase.from("home_collection_requests").select("*").eq("id", id).maybeSingle();
      if (!active) return;
      if (!data || ["Cancelled", "Completed", "No Response"].includes(data.status)) {
        setLoadError("This booking is unavailable or closed. Please check Test bookings.");
        return;
      }
      const r = data as Record<string, unknown>;
      const lab = r.visit_mode === "lab";
      setHomeId(id);
      setOnlineLab(lab);
      const quote = r.booking_quote as BookingQuote | null;
      const changed = r.confirmed_test_package && r.confirmed_test_package !== r.test_package_required;
      if (quote && !changed) {
        const lines: Picked[] = [];
        for (const line of quote.tests) {
          const test = master.tests.find(t => t.code === line.code && t.is_active);
          if (test) lines.push({ test, price: line.price_inr,
            ...(Number(test.price_inr) !== line.price_inr ? { typed: String(line.price_inr) } : {}) });
        }
        setPicked(lines);
        if (lines.length !== quote.tests.length || quote.total === null)
          setBookingWarning("Some tests need review. Confirm the final selection and total with the patient.");
        else if (lines.some(line => line.typed))
          setBookingWarning("Current rates differ. The original booking prices are shown. Confirm before billing.");
      } else if (changed) setBookingWarning("Confirmed tests changed. Select them manually and confirm the revised bill.");
      setP((x) => ({
        ...x,
        name: String(r.full_name ?? ""),
        mobile: String(r.mobile ?? ""),
        email: String(r.email ?? ""),
        address: lab ? "" : String(r.confirmed_address ?? r.full_address ?? r.area_location ?? ""),
        years: r.patient_age != null ? String(r.patient_age) : x.years,
        sex: (["female", "male", "other"].includes(String(r.patient_sex)) ? r.patient_sex : x.sex) as Sex | "",
        notes: r.confirmed_test_package || r.test_package_required ? `Booked: ${String(r.confirmed_test_package || r.test_package_required)}` : x.notes,
      }));
      clearPrefillUrl();
    })();
    return () => { active = false; };
  }, [search, master, editId]);

  // One standard rate per test, set on the Test prices page.
  const priceFor = (t: LabTest) => Number(t.price_inr);

  // Every active test, grouped like the report, filtered by what's typed.
  const groups = useMemo(() => {
    if (!master) return [];
    const s = q.trim().toLowerCase();
    const pool = master.tests
      .filter((t) => t.is_active && (s ? testMatches(t, s) : !t.code.startsWith("DEMO")))
      .sort((a, b) => a.name.localeCompare(b.name));
    // Single tests have no category; use their parameter's (or panel's) department.
    const dept = (t: LabTest) => {
      const c = t.lab_test_components?.[0];
      return (
        t.category ||
        (c?.parameter_id ? master.parameters.find((x) => x.id === c.parameter_id)?.department : null) ||
        (c?.panel_id ? master.panels.find((x) => x.id === c.panel_id)?.department : null) ||
        "Other tests"
      );
    };
    const by = new Map<string, LabTest[]>();
    for (const t of pool) {
      const g = dept(t);
      by.set(g, [...(by.get(g) ?? []), t]);
    }
    return [...by.entries()]
      .sort(([a], [b]) => (GROUP_ORDER.indexOf(a) + 1 || 99) - (GROUP_ORDER.indexOf(b) + 1 || 99))
      .map(([name, tests]) => ({ name, tests }));
  }, [master, q]);
  // While filtering: the matches in screen order, and the one ↑/↓ has highlighted (Enter adds it).
  const testHits = q.trim() ? groups.flatMap((g) => g.tests) : [];
  const activeTest = testHits[Math.min(activeIdx, testHits.length - 1)] ?? undefined;
  // Ticked tests move to the top of the list, in the order they were ticked. While filtering they stay in
  // their place among the matches, so Enter still adds the best match.
  const pickedIds = new Set(picked.map((x) => x.test.id));
  const shownGroups =
    q.trim() || !picked.length
      ? groups
      : [{ name: "", tests: picked.map((x) => x.test) }, ...groups.map((g) => ({ ...g, tests: g.tests.filter((t) => !pickedIds.has(t.id)) })).filter((g) => g.tests.length)];

  const toggle = (t: LabTest) => {
    setPicked((list) => (list.some((x) => x.test.id === t.id) ? list.filter((x) => x.test.id !== t.id) : [...list, { test: t, price: priceFor(t) }]));
    setErrors((er) => ({ ...er, tests: "" }));
    setErrors((e) => ({ ...e, tests: "" }));
  };

  // The row moves when it's ticked, which would drop the focus and send the next Tab to the start of the page.
  const tickInList = (t: LabTest) => {
    toggle(t);
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`#rg-test-${CSS.escape(t.id)} input`)?.focus({ preventScroll: true }));
  };

  // A price changed on the bill, for this order only. Clearing the box leaves it blank until a price is typed.
  const setLinePrice = (id: string, text: string) => {
    const clean = text.replace(/[^\d.]/g, "");
    setPicked((list) => list.map((x) => (x.test.id === id ? { ...x, typed: clean, price: Number(clean) || 0 } : x)));
    setErrors((er) => ({ ...er, [`price-${id}`]: "" }));
  };
  const resetLinePrice = (id: string) => setPicked((list) => list.map((x) => (x.test.id === id ? { test: x.test, price: priceFor(x.test) } : x)));

  const subtotal = picked.reduce((s, x) => s + x.price, 0);
  const disc = onlineLab ? labSavings(subtotal) : Math.min(Math.max(Number(discount) || 0, 0), subtotal);
  const total = subtotal - disc;
  // On an order being edited, money already received stays; only what is typed now is added.
  const paidBefore = editing ? paidOn(editing.bundle) : 0;
  const paying = payAmount === null ? (editing ? 0 : total) : Math.max(Number(payAmount) || 0, 0);
  const balance = money(total - paidBefore - paying);

  useEffect(() => {
    const s = p.name.replace(/[,()"\\%*:]/g, " ").trim();
    if (!nameTyped || patientId || s.length < 2) {
      void Promise.resolve().then(() => setNameHits([]));
      return;
    }
    let stale = false;
    const t = window.setTimeout(async () => {
      const [visits, other] = await Promise.all([
        staffSupabase.from("lab_visits").select(`id, patient_id, patient_name, mobile, visit_date, age_years, age_months, age_days, sex, email, date_of_birth, address, ${CURRENT_CHART}`).neq("status", "cancelled").ilike("patient_name", `%${s}%`).order("created_at", { ascending: false }).limit(100),
        loadOtherSources(s, { reports: 60, records: 20 }),
      ]);
      if (stale) return;
      setNameHits(mergeQuick((visits.data ?? []) as unknown as Parameters<typeof mergeQuick>[0], other.reports, other.records).slice(0, 6));
      setNameActive(-1);
    }, 200);
    return () => {
      stale = true;
      window.clearTimeout(t);
    };
  }, [p.name, nameTyped, patientId]);

  // Picking a patient opens the form with their details filled in, like the New order popup.
  const pickPatient = async (hit: QuickPerson) => {
    if (editing) {
      // The order stays; only the person on it changes. Nothing of the earlier one is left behind.
      setNameTyped(false);
      setMobileTyped(false);
      setNameHits([]);
      setMobileHits([]);
      try {
        const d = await loadPerson(hit);
        const sex = (["female", "male", "other"].includes(d.sex) ? d.sex : "") as Sex | "";
        const age = hit.key.startsWith("online:") ? ageFromDob(d.dob, todayIST()) : null;
        const person = { name: d.name, dob: d.dob, ...(age ?? { years: d.years, months: d.months, days: d.days }), sex, mobile: d.mobile, email: d.email, address: d.address };
        setP((x) => ({ ...x, ...person }));
        setPatientId(d.patientId);
        setEditing((x) => (x ? { ...x, person: { ...person, patientId: d.patientId, age: ageOf(person) } } : x));
        setSamePatient(null);
        setSexFromName(Boolean(sex) && sexFromTitle(d.name) === sex);
        setAutoTitle(false);
        setErrors({});
      } catch (e) {
        toast({ tone: "danger", title: "Couldn't fill in the patient", description: e instanceof Error ? e.message : undefined });
      }
      return;
    }
    // Choosing a suggestion fills the patient on this draft. Tests (including
    // any price edits) may already have been entered before the name or mobile.
    resetPatient();
    setNameTyped(false);
    setMobileTyped(false);
    setNameHits([]);
    setMobileHits([]);
    setStash(null);
    router.push(hit.orderHref);
  };

  // Typing a mobile (4 digits or more) lists earlier patients with it, like the name box does.
  useEffect(() => {
    const digits = p.mobile.replace(/\D/g, "").replace(/^(91|0)(?=\d{10}$)/, "");
    if (!mobileTyped || (patientId && !editing) || digits.length < 4) {
      void Promise.resolve().then(() => setMobileHits([]));
      return;
    }
    let stale = false;
    const t = window.setTimeout(async () => {
      const [visits, other] = await Promise.all([
        staffSupabase.from("lab_visits").select(`id, patient_id, patient_name, mobile, visit_date, age_years, age_months, age_days, sex, email, date_of_birth, address, ${CURRENT_CHART}`).neq("status", "cancelled").ilike("mobile", `%${digits}%`).order("created_at", { ascending: false }).limit(100),
        loadOtherSources(digits, { reports: 60, records: 20 }),
      ]);
      if (stale) return;
      setMobileHits(mergeQuick((visits.data ?? []) as unknown as Parameters<typeof mergeQuick>[0], other.reports, other.records).slice(0, 6));
      setMobileActive(-1);
    }, 200);
    return () => {
      stale = true;
      window.clearTimeout(t);
    };
  }, [p.mobile, mobileTyped, patientId, editing]);

  const doctorChanged = Boolean(editing && p.doctor !== editing.doctor);
  const doctorMatch =
    (editing && !doctorChanged
      ? // The order's own doctor, even one no longer active.
        master?.doctors.find((d) => d.id === editing.bundle.visit.doctor_id)
      : master?.doctors.find((d) => d.is_active && d.name.toLowerCase() === p.doctor.trim().toLowerCase())) ?? null;
  const doctorId = doctorMatch?.id ?? null;
  // The patient's prices never change with the doctor; only the doctor's fee does. Fetch the
  // picked doctor's own test cuts afresh, so a rate set a moment ago in Referring doctors counts.
  useEffect(() => {
    if (!doctorId) return;
    let live = true;
    void loadDoctorTestRates(doctorId).then(({ rates, status }) => {
      if (live) setOwnCuts((m) => new Map(m).set(doctorId, { cuts: rates.get(doctorId) ?? new Map(), status }));
    });
    return () => {
      live = false;
    };
  }, [doctorId]);
  const feeRate = doctorMatch?.referral_pct != null ? Number(doctorMatch.referral_pct) : null;
  const ownState = doctorId ? ownCuts.get(doctorId) : undefined;
  // "loading" until this doctor's own cuts are known; "error" when they couldn't be loaded.
  const cutsState = !doctorId ? "ok" : !ownState ? "loading" : ownState.status === "error" ? "error" : "ok";
  const own = ownState?.cuts;
  // Per test: the doctor's own % for it, else the test's own Referral %, else the doctor's usual %, reduced in proportion to any discount.
  const testPct = new Map((master?.tests ?? []).map((t) => [t.id, t.referral_pct != null ? Number(t.referral_pct) : null]));
  const feeLines = picked.map((x) => ({ test_id: x.test.id, price_inr: x.price }));
  const feeOf = (lines: FeeLine[], gross: number, net: number, cuts: DoctorTestPct | undefined) =>
    doctorMatch && lines.length && !(missingRate(lines, testPct, feeRate, cuts) && lines.every((l) => cutPctFor(l.test_id, testPct, null, cuts) == null))
      ? referralFee(lines, testPct, feeRate, gross, net, cuts)
      : null;
  // On an order being edited, the cut saved with it stays unless the doctor, tests, prices or discount change.
  const was = editing?.bundle;
  const wasLines = (was?.tests ?? []).filter((t) => t.status !== "cancelled").map((t) => ({ test_id: t.test_id, price_inr: Number(t.price_inr) }));
  const wasTotal = Number(was?.invoice?.total_inr ?? 0);
  const billChanged =
    total !== wasTotal || subtotal !== Number(was?.invoice?.subtotal_inr ?? 0) || feeLines.length !== wasLines.length || feeLines.some((l) => !wasLines.some((w) => w.test_id === l.test_id && w.price_inr === l.price_inr));
  const savedFee = was?.visit.referral_fee_inr != null ? Number(was.visit.referral_fee_inr) : null;
  const keepsFee = (cuts: DoctorTestPct | undefined) =>
    Boolean(was) && !doctorChanged && (!billChanged || savedFee == null || savedFee !== feeOf(wasLines, Number(was?.invoice?.subtotal_inr ?? 0), wasTotal, cuts));
  const autoFeeWith = (cuts: DoctorTestPct | undefined) => (keepsFee(cuts) ? savedFee : feeOf(feeLines, subtotal, total, cuts));
  const feeAuto = cutsState === "ok" ? autoFeeWith(own) : null;
  const ownUsed = picked.some((x) => own?.has(x.test.id));
  const feeBasis = picked.map((x) => `${x.test.code} ${cutPctFor(x.test.id, testPct, feeRate, own) ?? 0}%`).join(", ");
  const fee = !doctorMatch ? null : feeTyped !== null ? (feeTyped.trim() === "" ? null : Math.max(0, Number(feeTyped) || 0)) : feeAuto;

  const addDoctor = async (name: string) => {
    try {
      const d = await saveDoctor({ name: doctorName(name), is_active: true });
      setMaster((m) => (m ? { ...m, doctors: [...m.doctors, d] } : m));
      toast({ tone: "success", title: "Referring doctor added", description: d.name });
      return d;
    } catch (e) {
      toast({ tone: "danger", title: "Couldn't add the doctor", description: e instanceof Error ? e.message : undefined });
      return null;
    }
  };

  // The lab number the next order gets: read again for another referrer (they can have their own letters) and after each order.
  useEffect(() => {
    if (!master || editing || editId) return;
    let stale = false;
    void peekLabNo(doctorId).then((no) => {
      if (stale) return;
      setNextNo(no ? { doctorId, labNo: no } : null);
      // A number typed for other letters can't be kept.
      setLabNo((typed) => (typed && no && typed.split("-")[0] === no.split("-")[0] && typed !== no ? typed : null));
    });
    return () => {
      stale = true;
    };
  }, [master, editing, editId, doctorId, recent, done]);
  useEffect(() => {
    if (!labNo || editing) return;
    let stale = false;
    void labNoProblem(doctorId, labNo).then((why) => !stale && setLabNoError(why));
    return () => {
      stale = true;
    };
  }, [labNo, editing, doctorId]);
  const typeLabNo = (no: string | null) => {
    setLabNo(no);
    setLabNoError("");
  };

  // Edited order: a name changed by hand is the same patient spelt right, or somebody else. Little else
  // changed and nearly the same letters means a correction; the line under the name says which, with a button to switch.
  const person = editing?.person;
  const renamed = Boolean(person) && normName(p.name) !== normName(person!.name);
  const seemsSame = !renamed || (nearlySame(normName(p.name), normName(person!.name)) && p.mobile === person!.mobile && p.sex === person!.sex && ageOf(p) === person!.age);
  const isSame = !renamed || (samePatient ?? seemsSame);
  const leftOver = !isSame && person ? [ageOf(p) !== "||" && ageOf(p) === person.age ? "age" : "", ...(["mobile", "email", "address"] as const).filter((k) => p[k].trim() && p[k] === person[k])].filter(Boolean) : [];

  /** Saves an edited order under its own number. Money comes last, so saving again after a failure can't record it twice. */
  const saveEdited = async (x: Editing, input: RegisterInput, back: number) => {
    const { visit: v, invoice: inv } = x.bundle;
    const now = await loadVisit(v.id);
    if (paidOn(now) !== paidOn(x.bundle)) throw new Error("A payment was recorded on this bill since you opened it. Check the amounts and save again.");
    const no = labNo ? await changeLabNo(v.id, labNo) : v.lab_no;

    const lines = x.bundle.tests.filter((t) => t.status !== "cancelled");
    const note = disc > 0 ? discountNote.trim() || null : null;
    if (billChanged || note !== (inv?.discount_note ?? null)) {
      await changeOrderTests(
        v.id,
        lines.filter((t) => !picked.some((y) => y.test.id === t.test_id)).map((t) => t.id),
        picked.filter((y) => !lines.some((t) => t.test_id === y.test.id)).map((y) => ({ test_id: y.test.id, price_inr: y.price })),
        {
          prices: lines.flatMap((t) => {
            const y = picked.find((z) => z.test.id === t.test_id);
            return y && y.price !== Number(t.price_inr) ? [{ id: t.id, price_inr: y.price }] : [];
          }),
          discount_inr: disc,
          discount_note: note,
        },
      );
    }

    // Their own record, found as registration finds it: by mobile and name, else a new one.
    let record = isSame ? x.person.patientId : null;
    const moved = x.person.patientId !== v.patient_id || renamed || input.mobile !== v.mobile;
    if (!record && moved && input.mobile) record = await linkPatient({ name: input.patient_name, mobile: input.mobile, email: input.email?.toLowerCase() ?? null, years: input.age_years ?? null, sex: input.sex });
    const patch: Partial<LabVisit> = {
      patient_id: record,
      patient_name: p.name === v.patient_name && p.sex === v.sex ? v.patient_name : input.patient_name,
      age_years: input.age_years ?? null,
      age_months: input.age_months ?? null,
      age_days: input.age_days ?? null,
      sex: input.sex as Sex,
      mobile: input.mobile ?? null,
      email: input.email?.toLowerCase() ?? null,
      address: input.address ?? null,
      clinical_notes: input.clinical_notes ?? null,
      visit_date: orderDate ?? todayIST(),
      // These columns are there once their migrations are applied.
      ...("date_of_birth" in v ? { date_of_birth: input.date_of_birth ?? null } : {}),
      ...(doctorChanged ? { doctor_id: input.doctor_id ?? null, doctor_name: input.doctor_name ?? null } : {}),
    };
    if ("referral_fee_inr" in v && (doctorChanged || billChanged || feeTyped !== null)) {
      if (!doctorMatch) patch.referral_fee_inr = doctorChanged ? null : savedFee;
      else if (feeTyped !== null) patch.referral_fee_inr = fee;
      else {
        const fresh = await loadDoctorTestRates(doctorMatch.id);
        patch.referral_fee_inr = fresh.status === "error" ? (doctorChanged ? null : savedFee) : autoFeeWith(fresh.rates.get(doctorMatch.id));
      }
    }
    await updateVisit(v.id, patch);
    if (patch.sex !== v.sex || patch.age_years !== v.age_years || patch.age_months !== v.age_months || patch.age_days !== v.age_days) await refreshRanges(await loadVisit(v.id));
    if (inv && back > 0) await addPayment(inv.id, -back, refundMode, null);
    else if (inv && paying > 0) await addPayment(inv.id, paying, mode, reference.trim() || null);
    return { visit_id: v.id, lab_no: no, bill_no: inv?.bill_no ?? "" };
  };
  // Money goes back the way it last came in.
  const refundMode = [...(was?.payments ?? [])].reverse().find((x) => Number(x.amount_inr) > 0)?.mode ?? "cash";

  // Back, reload and staff navigation all leave the current document.
  const hasUnsavedEdit = Boolean(editing && !done && (
    labNo || paying > 0 || feeTyped !== null ||
    filledIn(p, picked, discount, discountNote, orderDate) !== editing.start
  ));
  const leaveApproved = useRef(false);
  useEffect(() => {
    if (!hasUnsavedEdit) return;
    const warn = (event: BeforeUnloadEvent) => {
      if (leaveApproved.current) return;
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [hasUnsavedEdit]);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    // "Create and enter results" goes straight to result entry for the new order;
    // "Create and next patient" stays here with an empty form for the next one.
    const intent = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value");
    const enterResults = intent === "results";
    const nextPatient = intent === "next";
    const found: Record<string, string> = {};
    if (p.name.trim().length < 2) found.name = "Enter the patient's name.";
    // Age is optional; a birthdate carried over from an earlier visit is kept as it is.
    if (p.years && Number(p.years) > 130) found.age = "Check the age.";
    if (!p.sex) found.sex = "Choose the sex. Normal ranges depend on it.";
    if (p.mobile && !isValidIndianMobile(p.mobile)) found.mobile = "Enter a 10-digit mobile, or leave it blank.";
    if (p.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email.trim())) found.email = "Check the email.";
    if (onlineProfile) {
      if (normName(p.name) !== normName(onlineProfile.name)) found.name = "This name differs from the selected profile. Select the right patient or start a new order.";
      if (!p.mobile || (onlineProfile.mobile && normalizeIndianMobile(p.mobile) !== onlineProfile.mobile)) {
        found.mobile = onlineProfile.mobile ? "Use the selected profile’s mobile or ask the patient to update it first." : "Enter a mobile for this patient’s report.";
      }
      if (p.email.trim().toLowerCase() !== onlineProfile.email.toLowerCase()) found.email = "Use the verified email for this online profile.";
    }
    if (!picked.length) found.tests = "Tick at least one test.";
    for (const x of picked) if (x.typed !== undefined && (x.typed.trim() === "" || Number.isNaN(Number(x.typed)))) found[`price-${x.test.id}`] = `Enter the price for ${x.test.name}, or 0.`;
    if (orderDate && orderDate > todayIST()) found.date = "Choose today or an earlier date.";
    if (paying > 0 && paying > money(Math.max(total - paidBefore, 0))) found.pay = editing ? "That's more than is due." : "Payment is more than the bill.";
    if (labNo && labNoError) found.labno = labNoError;
    setErrors(found);
    const first = Object.keys(found)[0];
    if (first) {
      document.getElementById(`rg-${first}`)?.focus();
      return;
    }

    // An edited order: ask before results come off it or money goes back.
    let back = 0;
    if (editing && was) {
      const losing = was.tests.filter((t) => t.status !== "cancelled" && !picked.some((x) => x.test.id === t.test_id) && was.results.some((r) => r.visit_test_id === t.id && (r.status !== "pending" || r.value_num != null || r.value_text?.trim())));
      if (losing.length) {
        const ok = await confirm({
          title: `Remove ${losing.map((t) => t.test_name).join(", ")}?`,
          description: "Results are already entered for it. They come off this order and its report. Adding the same test again brings them back.",
          confirmLabel: "Remove",
          tone: "danger",
        });
        if (!ok) return;
      }
      // Already paid more than the new total: the extra goes back as a refund, so the bill still adds up.
      if (total < wasTotal && paidBefore > total) {
        back = money(paidBefore - total);
        const ok = await confirm({
          title: `Give back ${rupees(back)}?`,
          description: `${rupees(paidBefore)} is already paid and the new total is ${rupees(total)}. The extra ${rupees(back)} is recorded as a refund (${PAYMENT_MODES.find((m) => m.value === refundMode)?.label}).`,
          confirmLabel: "Save and record the refund",
        });
        if (!ok) return;
      }
    }

    // "Create order and print receipt": open the bill's tab now, while the click still counts.
    const billWin = enterResults || nextPatient ? null : window.open("", "_blank");
    setSaving(true);
    setSaveError("");
    const input: RegisterInput = {
      patient_id: patientId,
      ...(onlineProfile ? { online_profile_id: onlineProfile.id } : {}),
      // No title typed: Mr. / Mrs. / Miss / Master from the sex, so the report always has one.
      patient_name: withTitle(patientName(p.name), p.sex, ageForTitle(p)),
      // No age typed but a birthdate known from an earlier visit: work the age out from it.
      ...(!p.years && !p.months && !p.days && p.dob && ageFromDob(p.dob, todayIST())
        ? (() => {
            const d = ageFromDob(p.dob, todayIST())!;
            return { age_years: d.years ? Number(d.years) : null, age_months: d.months ? Number(d.months) : null, age_days: d.days ? Number(d.days) : null };
          })()
        : { age_years: p.years ? Number(p.years) : null, age_months: p.months ? Number(p.months) : null, age_days: p.days ? Number(p.days) : null }),
      // Not another person's birthdate.
      date_of_birth: (isSame && p.dob) || null,
      sex: p.sex,
      mobile: p.mobile ? normalizeIndianMobile(p.mobile) : null,
      email: p.email.trim() || null,
      address: p.address.trim() || null,
      doctor_id: doctorMatch?.id ?? null,
      doctor_name: doctorMatch ? `${doctorMatch.name}${doctorMatch.qualification ? `, ${doctorMatch.qualification}` : ""}` : p.doctor.trim() || null,
      // The form doesn't ask about the sample: every order is the main lab's, routine and collected now.
      centre_id: null,
      sample_source: homeId && !onlineLab ? "home" : "lab",
      home_collection_id: homeId,
      priority: "routine",
      clinical_notes: p.notes.trim() || null,
      collected: true,
      price_list_id: priceListId || null,
      tests: picked.map((x) => ({ test_id: x.test.id, price_inr: x.price })),
      discount_inr: disc,
      discount_note: onlineLab ? (disc ? "Online lab visit" : null) : discountNote.trim() || null,
      bill_to: "patient",
      account_name: null,
      payment: paying > 0 ? { amount_inr: paying, mode, reference: reference.trim() || null } : null,
    };
    try {
      // A worked-out fee is saved only from this doctor's cuts as they are now (read again here, so a
      // slow load or a rate changed a moment ago can't save a wrong fee). If they can't be read, no fee
      // is saved and Doctor statements works it out from the rates later.
      let feeToSave = editing ? null : fee;
      if (!editing && doctorMatch && feeTyped === null) {
        const fresh = await loadDoctorTestRates(doctorMatch.id);
        feeToSave = fresh.status === "error" ? null : autoFeeWith(fresh.rates.get(doctorMatch.id));
      }
      const res = editing ? await saveEdited(editing, input, back) : labNo ? await registerVisitAs(input, labNo) : await registerVisit(input);
      const backdate = !editing && orderDate && orderDate < todayIST() ? orderDate : null;
      if (backdate) {
        const { error } = await staffSupabase.from("lab_visits").update({ visit_date: backdate }).eq("id", res.visit_id);
        if (error) toast({ tone: "warning", title: "The order was saved with today's date", description: "The date you chose couldn't be saved. Delete this order and make it again." });
      }
      // The fee is kept on the order, so a later change to the doctor's rate never changes past months.
      if (feeToSave != null) await staffSupabase.from("lab_visits").update({ referral_fee_inr: feeToSave }).eq("id", res.visit_id);
      const again = was?.visit.report_id ? "Publish its report again to update the patient's copy. " : "";
      if (nextPatient) {
        setRecent((list) => [
          {
            visit_id: res.visit_id,
            lab_no: res.lab_no,
            name: input.patient_name,
            age_years: input.age_years ?? null,
            age_months: input.age_months ?? null,
            age_days: input.age_days ?? null,
            sex: p.sex,
            tests: picked.map((x) => ({ test_id: x.test.id, test_name: x.test.name })),
            at: was?.visit.created_at ?? new Date().toISOString(),
          },
          ...list.filter((r) => r.visit_id !== res.visit_id),
        ]);
        toast({ tone: "success", title: `Saved · ${res.lab_no}`, description: `${input.patient_name}. ${again}The form is ready for the next patient.` });
        reset();
        setQ("");
        setActiveIdx(0);
        setNameHits([]);
        clearPrefillUrl();
        window.scrollTo({ top: 0 });
        window.setTimeout(() => document.getElementById("rg-name")?.focus(), 0);
        return;
      }
      if (enterResults) {
        if (editing) toast({ tone: "success", title: `Saved · ${res.lab_no}`, description: again.trim() || undefined });
        else toast({ tone: "success", title: `Order created · ${res.lab_no}`, description: `Bill ${res.bill_no}. Enter the results below.` });
        leaveApproved.current = true;
        openPage(`/admin/lab/visit/?id=${res.visit_id}`);
        return;
      }
      void openBill(res.visit_id, true, billWin);
      setDone({
        ...res,
        edited: Boolean(editing),
        total,
        paid: paidBefore + paying - back,
        mode,
        ageY: input.age_years ?? null,
        ageM: input.age_months ?? null,
        ageD: input.age_days ?? null,
        snapshot: {
          name: input.patient_name,
          age: [p.years && `${p.years} Y`, p.months && `${p.months} M`, p.days && `${p.days} D`].filter(Boolean).join(" "),
          sex: p.sex,
          mobile: input.mobile ?? "",
          doctor: input.doctor_name ?? WALK_IN,
          tests: picked,
          subtotal,
          discount: disc,
          billTo: "Patient",
        },
      });
      window.scrollTo({ top: 0 });
    } catch (err) {
      billWin?.close();
      const msg = err instanceof Error ? err.message : "";
      if (err instanceof LabNoTaken) {
        setLabNoError(msg);
        document.getElementById("rg-labno")?.focus();
      }
      // What did get saved counts as saved, so saving again only does what is left.
      if (editing) {
        const now = await loadVisit(editing.bundle.visit.id).catch(() => null);
        if (now) {
          setEditing({ ...editing, bundle: now });
          if (paidOn(now) !== paidBefore) setPayAmount(null);
          if (now.visit.lab_no === labNo) setLabNo(null);
        }
      }
      setSaveError(
        /lab_visit_has_age/.test(msg)
          ? "Saving without an age needs a small database update (migration 20261201160000). Enter the age for now."
          : msg || "Couldn't save the registration.",
      );
    } finally {
      setSaving(false);
    }
  };

  const resetPatient = () => {
    setDone(null);
    setEditing(null);
    setSamePatient(null);
    typeLabNo(null);
    setFeeTyped(null);
    setP(blank);
    setSexFromName(false);
    setAutoTitle(false);
    setPatientId(null);
    setOnlineProfile(null);
    setDiscount("");
    setDiscountNote("");
    setPayAmount(null);
    setReference("");
    setHomeId(null);
    setOnlineLab(false);
    setBookingWarning("");
    setOrderDate(null);
    setErrors({});
  };

  const reset = () => {
    resetPatient();
    setPicked([]);
  };

  /** The order's A4 bill as a PDF, in a tab opened during the click (so the browser allows it). */
  const openBill = async (visitId: string, letterhead: boolean, win: Window | null = window.open("", "_blank")) => {
    try {
      const bundle = await loadVisit(visitId);
      const bytes = await buildBillPdf(bundle, { letterhead });
      const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
      if (win) win.location.href = url;
      else window.open(url, "_blank");
      window.setTimeout(() => URL.revokeObjectURL(url), 120_000);
    } catch (e) {
      win?.close();
      toast({ tone: "danger", title: "Couldn't make the bill", description: e instanceof Error ? e.message : undefined });
    }
  };

  /* ---------- Saved ---------- */

  if (done) {
    const s = done.snapshot;
    return (
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
        <Card className="text-center">
          <CheckCircle2 className="mx-auto size-10 text-success" aria-hidden="true" />
          <h1 className="mt-3 text-2xl font-semibold text-fg">{done.edited ? "Saved" : "Registered"}</h1>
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
            <Button variant="secondary" icon={<Printer />} onClick={() => void openBill(done.visit_id, true)}>
              Print bill
            </Button>
            <Button variant="ghost" icon={<FileText />} onClick={() => void openBill(done.visit_id, false)}>
              Bill for letterhead paper
            </Button>
            <Button variant="secondary" icon={<UserPlus />} onClick={reset}>
              Next patient
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  /* ---------- Form ---------- */

  if (loadError) {
    return (
      <div className="flex flex-col gap-6">
        <h1 className="text-2xl font-semibold tracking-tight text-fg">New order</h1>
        <Alert tone="danger">{loadError}</Alert>
      </div>
    );
  }
  if (!master || portal || (editId && !editing)) {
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
        <h1 className="text-2xl font-semibold tracking-tight text-fg">New order</h1>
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

  /** Back to the order's own page, leaving it as it was. */
  const cancelEdit = async () => {
    if (!editing) return;
    if (hasUnsavedEdit && !(await confirm({ title: "Leave without saving?", description: `Your changes to ${editing.bundle.visit.lab_no} are dropped. The order stays as it was.`, confirmLabel: "Leave", cancelLabel: "Keep editing" }))) return;
    leaveApproved.current = true;
    openPage(`/admin/lab/visit/?id=${editing.bundle.visit.id}`);
  };
  const editedOrder = editing?.bundle.visit;

  /** Empties every field (patient, tests, bill) for a fresh order; asks first if anything was filled in. */
  const clearForm = async () => {
    const filled = Boolean(p.name || p.mobile || p.email || p.years || p.address || p.doctor || p.sex || picked.length || discount || reference);
    if (filled) {
      const ok = await confirm({ title: "Clear the form?", description: "Everything typed and ticked here is removed, so you can start a fresh order.", confirmLabel: "Clear form", cancelLabel: "Keep it" });
      if (!ok) return;
    }
    reset();
    setQ("");
    setActiveIdx(0);
    setNameHits([]);
    setSaveError("");
    clearPrefillUrl();
    window.scrollTo({ top: 0 });
    document.getElementById("rg-name")?.focus();
  };

  return (
    <form
      data-registration=""
      onSubmit={(e) => void submit(e)}
      // Ctrl+Enter (Cmd+Enter on a Mac) anywhere in the form: create the order and start the next patient.
      onKeyDownCapture={(e) => {
        if (e.key !== "Enter" || !(e.ctrlKey || e.metaKey) || saving) return;
        e.preventDefault();
        e.stopPropagation();
        e.currentTarget.requestSubmit(document.getElementById("rg-next") as HTMLButtonElement | null);
      }}
      // Tab goes from box to box, past the small buttons in between, and ends on the first Create button.
      // Enter in a box does the same instead of submitting the order; only the Create buttons submit.
      onKeyDown={(e) => {
        if (e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey) return;
        const el = e.target as HTMLElement;
        if (e.key === "Tab") {
          const box = el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement || el.id === "rg-doctor";
          // Shift+Tab is the browser's own, so every button can still be reached from the keyboard. Only the date
          // needs help: browsers stop at its day, month, year and calendar button in turn (arrow keys still do).
          if (!box || (e.shiftKey && (el as HTMLInputElement).type !== "date")) return;
          // The tests are the last thing to fill in for most orders, so Tab goes from them straight to Create.
          // The bill is already worked out; Shift+Tab from Create goes back into it.
          const toCreate = Boolean(el.closest("#rg-tests-card"));
          const next = (toCreate ? null : nextBox(e.currentTarget, el, e.shiftKey)) ?? (e.shiftKey ? null : document.getElementById("rg-next"));
          if (!next) return;
          e.preventDefault();
          goToBox(next);
        } else if (e.key === "Enter") {
          if (!(el instanceof HTMLInputElement) || el.type === "checkbox" || el.type === "radio") return;
          e.preventDefault();
          const next = nextBox(e.currentTarget, el);
          if (next) goToBox(next);
        }
      }}
      noValidate
      className="flex flex-col gap-6"
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-fg">{editedOrder ? "Edit order" : "New order"}</h1>
          <p className="mt-1 text-sm text-fg-subtle">
            {editedOrder ? "Change anything here, then save. It stays the same order." : `Patient, tests and bill in one go.${nextNo ? "" : " The lab number is given when you save."}`}
          </p>
          {editedOrder ? (
            <LabNoBox
              labNo={editedOrder.lab_no}
              chosen={labNo}
              problem={labNoError}
              locked={editedOrder.report_id || editedOrder.status === "published" ? "The report is released with this number, so it can't change." : editedOrder.status === "cancelled" ? "This order is cancelled." : undefined}
              onChange={typeLabNo}
            />
          ) : nextNo ? (
            <LabNoBox labNo={nextNo.labNo} chosen={labNo} problem={labNoError} onChange={typeLabNo} />
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          {homeId ? <Badge tone="info">{onlineLab ? "Online lab visit" : "Home collection"}</Badge> : null}
          {editedOrder ? (
            <Button type="button" variant="secondary" size="sm" icon={<X />} onClick={() => void cancelEdit()}>
              Cancel
            </Button>
          ) : (
            <Button type="button" variant="secondary" size="sm" icon={<RotateCcw />} onClick={() => void clearForm()}>
              Clear form
            </Button>
          )}
        </div>
      </div>
      {editedOrder?.report_id ? <Alert tone="info">This order&apos;s report is already published. The patient keeps seeing that report until you publish again.</Alert> : null}

      {recent.length ? (
        <Card padded={false} className="overflow-hidden">
          <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3">
            <h2 className="text-sm font-semibold text-fg">
              Saved just now <span className="font-normal text-fg-subtle">· {recent.length}</span>
            </h2>
            <button type="button" onClick={() => setRecent([])} className="text-xs text-fg-subtle hover:text-fg">
              Hide
            </button>
          </div>
          <ul className="max-h-56 divide-y divide-line overflow-y-auto">
            {recent.map((r) => (
              <li key={r.visit_id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-2.5 text-sm">
                <span className="w-24 font-mono font-semibold text-fg">{r.lab_no}</span>
                <span className="min-w-0 flex-1 truncate text-fg">
                  {r.name} <span className="text-fg-subtle">· {r.tests.map((t) => t.test_name).join(", ")}</span>
                </span>
                <span className="flex items-center gap-2">
                  <SampleLabelsButton visit={{ lab_no: r.lab_no, patient_name: r.name, age_years: r.age_years, age_months: r.age_months, age_days: r.age_days, sex: r.sex, created_at: r.at }} tests={r.tests} />
                  <Button size="sm" variant="ghost" icon={<Printer />} onClick={() => void openBill(r.visit_id, true)}>
                    Bill
                  </Button>
                  <Button size="sm" variant="ghost" href={`/admin/lab/visit/?id=${r.visit_id}`} icon={<ClipboardList />}>
                    Results
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex min-w-0 flex-col gap-6">
          {/* Patient */}
          <Card>
            <h2 className="font-semibold text-fg">Patient and referrer</h2>
            {onlineProfile && (
              <p role="status" className="mt-2 break-words text-sm text-fg-muted">
                Online profile · <strong>{onlineProfile.name}</strong> · {onlineProfile.email}. Check the patient’s identity before saving. Published reports will appear in this account.
              </p>
            )}
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div className="relative">
                <Field id="rg-name" label="Full name" required error={err("name")}>
                  <Input
                    id="rg-name"
                    // Chrome ignores autocomplete="off" for name fields but never autofills search boxes,
                    // so its saved-address popup can't cover our patient suggestions.
                    type="search"
                    autoComplete="off"
                    role="combobox"
                    aria-autocomplete="list"
                    aria-expanded={nameHits.length > 0}
                    // Shows each word capitalised while typing ("mohan" reads "Mohan"); tidied for real on leaving the field.
                    className="capitalize [&::-webkit-search-cancel-button]:hidden"
                    value={p.name}
                    onChange={(e) => {
                      const name = e.target.value;
                      // "Mr Navin Shah" sets Male, "Mrs ..." / "Miss ..." Female, unless staff already picked the sex themselves.
                      const titled = sexFromTitle(name);
                      // Staff changed the title themselves: it no longer follows the sex.
                      const lead = (s: string) => s.trim().split(/[\s.]+/)[0]?.toLowerCase() ?? "";
                      if (lead(name) !== lead(p.name)) setAutoTitle(false);
                      setP((x) => ({ ...x, name, ...(titled && (!x.sex || sexFromName) ? { sex: titled } : {}) }));
                      setErrors((er) => ({ ...er, name: "", ...(titled ? { sex: "" } : {}) }));
                      if (titled && (!p.sex || sexFromName)) setSexFromName(true);
                      setPatientId(null);
                      setSamePatient(null);
                      setNameTyped(true);
                    }}
                    onKeyDown={(e) => {
                      if (!nameHits.length) return;
                      if (e.key === "ArrowDown") {
                        e.preventDefault();
                        setNameActive((i) => Math.min(i + 1, nameHits.length - 1));
                      } else if (e.key === "ArrowUp") {
                        e.preventDefault();
                        setNameActive((i) => Math.max(i - 1, -1));
                      } else if (e.key === "Enter" && nameActive >= 0) {
                        e.preventDefault();
                        void pickPatient(nameHits[nameActive]);
                      } else if (e.key === "Escape") {
                        setNameHits([]);
                      }
                    }}
                    onBlur={() => {
                      window.setTimeout(() => setNameHits([]), 150);
                      // The title stays (it prints on the report), tidied: "mr chetan mota" -> "Mr. Chetan Mota".
                      // No title but the sex is chosen: put one in ("Hardik Dagha", Male -> "Mr. Hardik Dagha").
                      if (!p.name.trim()) return;
                      const tidy = patientName(p.name);
                      const name = withTitle(tidy, p.sex, ageForTitle(p));
                      setP((x) => ({ ...x, name }));
                      if (name !== tidy) setAutoTitle(true);
                    }}
                    aria-invalid={errors.name ? true : undefined}
                    aria-describedby={describedBy("rg-name", { error: errors.name })}
                  />
                </Field>
                {nameHits.length ? <PatientHits hits={nameHits} active={nameActive} onActive={setNameActive} onPick={(h) => void pickPatient(h)} footer="Not listed? Keep typing to add a new patient." /> : null}
                {renamed && person && !nameHits.length ? (
                  <p className="mt-1.5 text-xs text-fg-subtle">
                    {isSame ? `Still ${person.name}, with the name corrected.` : `Saved as a different patient, not ${person.name}.`}{" "}
                    <button type="button" onClick={() => setSamePatient(!isSame)} className="font-medium text-accent hover:underline">
                      {isSame ? "It's a different patient" : "Same patient, only the name is corrected"}
                    </button>
                    {leftOver.length ? <span className="mt-0.5 block font-medium text-danger">Check the {leftOver.join(", ").replace(/, (\w+)$/, " and $1")}: still {person.name}&apos;s.</span> : null}
                  </p>
                ) : null}
              </div>
              <div>
                <p id="rg-age-label" className="text-sm font-medium text-fg">
                  Age <span className="font-normal text-fg-subtle">(optional)</span>
                </p>
                <div className="relative mt-1.5">
                  <Input
                    id="rg-age"
                    inputMode="numeric"
                    aria-labelledby="rg-age-label"
                    aria-invalid={errors.age ? true : undefined}
                    value={p.years}
                    placeholder="-"
                    onChange={(e) => {
                      setP((x) => {
                        const nx = { ...x, years: e.target.value.replace(/\D/g, "").slice(0, 3), months: "", days: "" };
                        // A title we put in follows the age: Mr. <-> Master, Mrs. <-> Miss.
                        return nx.name.trim() ? { ...nx, name: withTitle(nx.name, nx.sex, ageForTitle(nx), "any") } : nx;
                      });
                      setErrors((er) => ({ ...er, age: "" }));
                    }}
                    className="pr-14 tabular"
                  />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-fg-subtle">years</span>
                </div>
                {p.dob && isSame && (
                  <p className="mt-1 text-xs text-fg-subtle">Born {formatDateOnly(p.dob)}</p>
                )}
                {/* A baby's age, saved earlier. Normal ranges depend on it. */}
                {editing && !Number(p.years) ? (
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    {(["months", "days"] as const).map((k) => (
                      <div key={k} className="relative">
                        <Input id={`rg-${k}`} inputMode="numeric" aria-label={`Age, ${k}`} placeholder="-" value={p[k]} onChange={(e) => set(k, e.target.value.replace(/\D/g, "").slice(0, 2))} className="pr-16 tabular" />
                        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-fg-subtle">{k}</span>
                      </div>
                    ))}
                  </div>
                ) : null}
                {errors.age ? <p className="mt-1 text-xs font-medium text-danger">{errors.age}</p> : null}
              </div>
              <div>
                <label htmlFor="rg-sex" className="text-sm font-medium text-fg">
                  Sex <span className="text-danger" aria-hidden="true">*</span>
                </label>
                <div className="mt-1.5">
                  <Select
                    id="rg-sex"
                    required
                    aria-invalid={errors.sex ? true : undefined}
                    value={p.sex}
                    onChange={(e) => {
                      const value = e.target.value as Sex;
                      set("sex", value);
                      setSexFromName(false);
                      // Male puts "Mr." in front of the name (Female "Mrs.", children Master / Miss), and swaps a title of the other sex.
                      if (!p.name.trim()) return;
                      const name =
                        value === "other"
                          ? autoTitle
                            ? stripTitle(p.name)
                            : p.name
                          : withTitle(p.name, value, ageForTitle(p));
                      if (name === p.name) return;
                      setP((x) => ({ ...x, name }));
                      setAutoTitle(value !== "other");
                    }}
                  >
                    <option value="" disabled>
                      Choose
                    </option>
                    <option value="female">Female</option>
                    <option value="male">Male</option>
                    <option value="other">Other</option>
                  </Select>
                </div>
                {errors.sex ? (
                  <p className="mt-1 text-xs font-medium text-danger">{errors.sex}</p>
                ) : sexFromName && p.sex && !(person && !renamed) ? (
                  <p className="mt-1 text-xs text-fg-subtle">Picked from the title in the name.</p>
                ) : null}
              </div>
              <div>
                <label htmlFor="rg-doctor" className="text-sm font-medium text-fg">
                  Referred by
                </label>
                <div className="mt-1.5">
                  <ReferrerPicker id="rg-doctor" doctors={master.doctors} value={p.doctor} onChange={(name) => {
                      set("doctor", name);
                      setFeeTyped(null);
                    }} onAdd={addDoctor} />
                </div>
              </div>
              <div className="relative">
                <Field id="rg-mobile" label="Mobile" optional={!onlineProfile} required={!!onlineProfile} hint="Type the number to see earlier patients with it." error={err("mobile")}>
                  <Input
                    id="rg-mobile"
                    inputMode="tel"
                    autoComplete="off"
                    role="combobox"
                    aria-autocomplete="list"
                    aria-expanded={mobileHits.length > 0}
                    value={p.mobile}
                    onChange={(e) => {
                      set("mobile", e.target.value);
                      setMobileTyped(true);
                    }}
                    onKeyDown={(e) => {
                      if (!mobileHits.length) return;
                      if (e.key === "ArrowDown") {
                        e.preventDefault();
                        setMobileActive((i) => Math.min(i + 1, mobileHits.length - 1));
                      } else if (e.key === "ArrowUp") {
                        e.preventDefault();
                        setMobileActive((i) => Math.max(i - 1, -1));
                      } else if (e.key === "Enter" && mobileActive >= 0) {
                        e.preventDefault();
                        void pickPatient(mobileHits[mobileActive]);
                      } else if (e.key === "Escape") {
                        setMobileHits([]);
                      }
                    }}
                    onBlur={() => window.setTimeout(() => setMobileHits([]), 150)}
                    aria-invalid={errors.mobile ? true : undefined}
                    aria-describedby={describedBy("rg-mobile", { hint: !errors.mobile, error: errors.mobile })}
                  />
                </Field>
                {mobileHits.length ? <PatientHits hits={mobileHits} active={mobileActive} onActive={setMobileActive} onPick={(h) => void pickPatient(h)} footer="Not listed? Carry on to add a new patient." /> : null}
              </div>
              <Field
                id="rg-email"
                label="Report delivery email"
                optional
                error={err("email")}
                hint="The account at this address can open the report, even if the patient’s name differs."
              >
                <Input
                  id="rg-email"
                  type="email"
                  placeholder="name@example.com"
                  value={p.email}
                  onChange={(e) => set("email", e.target.value)}
                  aria-invalid={errors.email ? true : undefined}
                  aria-describedby={describedBy("rg-email", { hint: !errors.email, error: errors.email })}
                />
              </Field>
              <Field
                id="rg-date"
                label="Date"
                error={err("date")}
                hint="Printed on the report and shown in Reports and Orders."
              >
                <Input
                  id="rg-date"
                  type="date"
                  value={orderDate ?? todayIST()}
                  max={todayIST()}
                  onChange={(e) => {
                    setOrderDate(e.target.value && e.target.value !== todayIST() ? e.target.value : null);
                    setErrors((er) => ({ ...er, date: "" }));
                  }}
                  aria-invalid={errors.date ? true : undefined}
                  aria-describedby={describedBy("rg-date", { hint: !errors.date, error: errors.date })}
                />
              </Field>
              <Field id="rg-address" label="Address" optional>
                <Input id="rg-address" value={p.address} onChange={(e) => set("address", e.target.value)} />
              </Field>
              {editedOrder?.clinical_notes ? (
                <Field id="rg-notes" label="Notes" optional className="sm:col-span-2">
                  <Input id="rg-notes" value={p.notes} onChange={(e) => set("notes", e.target.value)} />
                </Field>
              ) : null}
            </div>
          </Card>

          {/* Tests: every test with its price; tick the ones ordered */}
          <Card id="rg-tests-card" padded={false} className="overflow-hidden">
            <div className="flex flex-col gap-3 border-b border-line px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="font-semibold text-fg">Tests</h2>
                <p className="text-sm text-fg-subtle" aria-live="polite">
                  {picked.length ? `${picked.length} selected · ${rupees(subtotal)}` : "Tick each test to order. Type to filter the list."}
                </p>
                {/* From a home booking: the tests the patient asked for. Saved as the order's notes. */}
                {bookingWarning && <p role="alert" className="text-sm font-medium text-danger">{bookingWarning}</p>}
                {homeId && p.notes ? <p className="mt-1 text-sm font-medium text-fg">{p.notes}</p> : null}
              </div>
              <div className="relative sm:w-72">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" aria-hidden="true" />
                <input
                  ref={searchRef}
                  id="rg-tests"
                  type="search"
                  value={q}
                  onChange={(e) => {
                    setQ(e.target.value);
                    setActiveIdx(0);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowDown" && testHits.length) {
                      e.preventDefault();
                      setActiveIdx((i) => Math.min(i + 1, testHits.length - 1));
                    } else if (e.key === "ArrowUp" && testHits.length) {
                      e.preventDefault();
                      setActiveIdx((i) => Math.max(i - 1, 0));
                    } else if (e.key === "Enter") {
                      e.preventDefault();
                      if (!activeTest) return;
                      // Enter adds the highlighted test (never un-ticks one) and clears the box for the next test.
                      if (!picked.some((x) => x.test.id === activeTest.id)) toggle(activeTest);
                      else toast({ tone: "info", title: `${activeTest.name} is already added` });
                      setQ("");
                      setActiveIdx(0);
                    } else if (e.key === "Escape" && q) {
                      e.preventDefault();
                      setQ("");
                      setActiveIdx(0);
                    }
                  }}
                  aria-activedescendant={activeTest ? `rg-test-${activeTest.id}` : undefined}
                  placeholder="Type a test, Enter to add"
                  aria-label="Filter tests"
                  aria-invalid={errors.tests ? true : undefined}
                  className="h-10 w-full rounded-md border border-line-input bg-surface pl-9 pr-3 text-sm text-fg shadow-xs outline-none placeholder:text-fg-subtle focus:border-focus focus:shadow-focus"
                />
              </div>
            </div>
            {errors.tests ? <p className="px-5 pt-3 text-sm font-medium text-danger">{errors.tests}</p> : null}
            {/* While filtering, a short list keeps a screen's height, or the page would shrink and jump back up. */}
            <div className={`max-h-[58rem] overflow-y-auto ${q ? "min-h-[min(58rem,calc(100vh-9rem))]" : ""}`}>
              {shownGroups.map((g) => (
                <section key={g.name} aria-label={g.name || "Ticked tests"}>
                  {g.name ? <h3 className="sticky top-0 z-10 border-b border-line bg-surface-muted px-5 py-1.5 text-xs font-semibold uppercase tracking-wide text-fg-subtle">{g.name}</h3> : null}
                  <ul className="divide-y divide-line">
                    {g.tests.map((t) => {
                      const on = pickedIds.has(t.id);
                      return (
                        <li
                          key={t.id}
                          id={`rg-test-${t.id}`}
                          ref={(el) => {
                            if (el && activeTest?.id === t.id) el.scrollIntoView({ block: "nearest" });
                          }}
                        >
                          <label
                            // A ticked test moves to the top, so the second click of a double-click would land on another one.
                            onClickCapture={(e) => {
                              if (e.detail < 2) return;
                              e.preventDefault();
                              e.stopPropagation();
                            }}
                            onMouseEnter={() => {
                              const i = testHits.findIndex((m) => m.id === t.id);
                              if (i >= 0) setActiveIdx(i);
                            }}
                            className={`flex cursor-pointer items-center gap-3 px-5 py-2.5 transition-colors ${activeTest?.id === t.id ? "bg-surface-muted shadow-[inset_3px_0_0_var(--color-accent)]" : on ? "bg-teal-50" : "hover:bg-surface-muted"}`}
                          >
                            {/* Not a Tab stop, or Tab would go through every test. From the keyboard: the box above (arrows, Enter). */}
                            <input type="checkbox" tabIndex={-1} checked={on} onChange={() => tickInList(t)} aria-label={`${t.name}, ${rupees(priceFor(t))}`} className="size-4 shrink-0 accent-teal-700" />
                            <span className="min-w-0 flex-1">
                              <span className={`text-sm ${on ? "font-semibold" : "font-medium"} text-fg`}>{t.name}</span> <span className="font-mono text-[11px] text-fg-subtle">{t.code}</span>
                              {t.sample_type ? <span className="block text-xs text-fg-subtle">{[t.sample_type, t.container].filter(Boolean).join(" · ")}</span> : null}
                            </span>
                            {activeTest?.id === t.id ? <kbd className="hidden rounded border border-line bg-surface px-1.5 py-0.5 text-[10px] text-fg-subtle sm:inline">{on ? "Added" : "Enter to add"}</kbd> : null}
                            <span className="tabular text-sm font-medium text-fg">{rupees(priceFor(t))}</span>
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
              {!groups.length ? <p className="px-5 py-6 text-sm text-fg-subtle">No test matches &ldquo;{q}&rdquo;.</p> : null}
            </div>
          </Card>
        </div>

        {/* Bill */}
        <aside className="flex flex-col gap-4 xl:sticky xl:top-6 xl:self-start">
          <Card>
            <h2 className="font-semibold text-fg">Bill</h2>
            {picked.length ? <p className="mt-1 text-xs text-fg-subtle">Change a price here for this order only. The Test catalogue stays the same.</p> : null}
            {picked.length ? (
              <ul className="mt-4 flex flex-col divide-y divide-line border-y border-line text-sm">
                {picked.map((x) => {
                  const list = priceFor(x.test);
                  const changed = x.typed !== undefined && x.price !== list;
                  const err = errors[`price-${x.test.id}`];
                  return (
                    <li key={x.test.id} className="flex items-center justify-between gap-2 py-2">
                      <span className="min-w-0">
                        <span className="block truncate text-fg">{x.test.name}</span>
                        {changed ? (
                          <span className="block text-xs text-fg-subtle">
                            Usually {rupees(list)} ·{" "}
                            <button type="button" onClick={() => resetLinePrice(x.test.id)} className="font-medium text-fg-muted underline underline-offset-2 hover:text-fg">
                              Use {rupees(list)}
                            </button>
                          </span>
                        ) : null}
                        {list > 0 && x.price > list && (
                          <span role="alert" className="block text-xs font-medium text-danger">
                            Above the usual rate. Use the displayed price. List extra services separately and obtain consent to a written estimate first, except in emergencies.
                          </span>
                        )}
                        {err ? <span className="block text-xs font-medium text-danger">{err}</span> : null}
                      </span>
                      <span className="flex shrink-0 items-center gap-1">
                        <span className="relative w-24">
                          <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-sm text-fg-subtle">₹</span>
                          <input
                            id={`rg-price-${x.test.id}`}
                            inputMode="decimal"
                            value={x.typed ?? String(x.price)}
                            onChange={(e) => setLinePrice(x.test.id, e.target.value)}
                            onFocus={(e) => e.target.select()}
                            aria-label={`Price of ${x.test.name} on this order`}
                            aria-invalid={err ? true : undefined}
                            title="Change the price for this order only"
                            className={`h-8 w-full rounded-md border bg-surface pl-6 pr-2 text-right text-sm tabular text-fg outline-none focus:border-focus focus:shadow-focus ${err ? "border-danger" : changed ? "border-accent" : "border-line-input"}`}
                          />
                        </span>
                        <button type="button" aria-label={`Remove ${x.test.name}`} onClick={() => toggle(x.test)} className="grid size-7 place-items-center rounded-md text-fg-subtle hover:bg-surface-muted hover:text-fg">
                          <X className="size-3.5" />
                        </button>
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="mt-4 rounded-md border border-dashed border-line-strong px-3 py-4 text-center text-sm text-fg-subtle">No tests selected yet</p>
            )}
            <dl className="mt-3 flex flex-col gap-2 text-sm">
              <div className="flex justify-between">
                <dt className="text-fg-muted">
                  Subtotal · {picked.length} test{picked.length === 1 ? "" : "s"}
                </dt>
                <dd className="tabular">{rupees(subtotal)}</dd>
              </div>
            </dl>
            {onlineLab ? <p className="mt-3 text-sm text-fg-muted">Online lab discount · ₹{disc} (5% from ₹500, capped at ₹100)</p> : <>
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
            </>}
            <div className="mt-4 flex items-baseline justify-between border-t border-line pt-4">
              <span className="font-semibold text-fg">Total</span>
              <span className="tabular text-2xl font-semibold text-fg">{rupees(total)}</span>
            </div>
            {doctorMatch && canEdit ? (
              <div className="mt-3 rounded-md border border-dashed border-line-strong bg-surface-muted/50 px-3 py-2.5">
                <div className="flex items-center justify-between gap-3">
                  <label htmlFor="rg-fee" className="text-sm font-medium text-fg">
                    Doctor&apos;s fee
                  </label>
                  <div className="relative w-28">
                    <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-sm text-fg-subtle">₹</span>
                    <Input id="rg-fee" inputMode="decimal" value={feeTyped ?? (feeAuto != null ? String(feeAuto) : "")} placeholder="0" onChange={(e) => setFeeTyped(e.target.value.replace(/[^\d.]/g, ""))} className="h-9 pl-6 text-right tabular" />
                  </div>
                </div>
                <p className="mt-1 text-xs text-fg-subtle">
                  {feeTyped !== null ? (
                    <>
                      Typed by you.{" "}
                      {feeAuto != null ? (
                        <button type="button" className="text-accent hover:underline" onClick={() => setFeeTyped(null)}>
                          Use the worked-out fee ({rupees(feeAuto)})
                        </button>
                      ) : null}
                    </>
                  ) : cutsState === "ok" && keepsFee(own) ? (
                    !billChanged || savedFee == null ? (
                      savedFee == null ? (
                        <>Worked out on {doctorMatch.name}&apos;s page.</>
                      ) : (
                        <>As saved on this order.</>
                      )
                    ) : (
                      <>The {rupees(savedFee)} saved earlier was typed by hand or at other rates, so it stays. Change it here if needed.</>
                    )
                  ) : feeAuto != null ? (
                    ownUsed ? (
                      `Worked out per test with ${doctorMatch.name}'s rates: ${feeBasis}${disc > 0 ? ", less the discount" : ""}. Not on the patient's bill.`
                    ) : (
                      `Worked out per test (each test's % or ${feeRate != null ? `${feeRate}%` : "the doctor's %"}). Not on the patient's bill.`
                    )
                  ) : cutsState === "loading" ? (
                    <>Checking {doctorMatch.name}&apos;s rates…</>
                  ) : cutsState === "error" ? (
                    <>Couldn&apos;t load {doctorMatch.name}&apos;s test cuts. Type the fee, or leave it blank and it&apos;s worked out later on the doctor&apos;s page.</>
                  ) : (
                    <>No rate set for {doctorMatch.name}. Type an amount, or set their cut in Doctors.</>
                  )}
                </p>
              </div>
            ) : null}

            {editing ? (
              <p className="mt-3 flex justify-between text-sm text-fg-muted">
                <span>Already paid</span>
                <span className="tabular">{rupees(paidBefore)}</span>
              </p>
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
            <p className={`mt-3 flex justify-between text-sm ${balance > 0 || (editing && balance < 0) ? "font-semibold text-danger" : "text-fg-muted"}`}>
              <span>{editing && balance < 0 ? "To give back" : "Balance due"}</span>
              <span className="tabular">{rupees(editing ? Math.abs(balance) : Math.max(balance, 0))}</span>
            </p>

            {saveError ? (
              <Alert tone="danger" className="mt-4">
                {saveError}
              </Alert>
            ) : null}
            <div className="mt-5 flex flex-col gap-2">
              {/* The usual choice, so it comes first. Ctrl+Enter anywhere in the form does the same. */}
              <Button id="rg-next" type="submit" name="intent" value="next" size="lg" block icon={<UserPlus />} disabled={saving}>
                {editing ? "Save and next patient" : "Create and next patient"}
              </Button>
              <p className="-mt-0.5 mb-1 text-center text-xs text-fg-subtle">{saving ? "Saving…" : "Saves and clears the form · Ctrl+Enter"}</p>
              <Button type="submit" name="intent" value="results" variant="accent" block icon={<FlaskConical />} disabled={saving}>
                {editing ? "Save and enter results" : "Create order and enter results"}
              </Button>
              <Button type="submit" name="intent" value="receipt" variant="warm" block icon={<Printer />} disabled={saving}>
                {editing ? "Save and print receipt" : "Create order and print receipt"}
              </Button>
            </div>
          </Card>
          <p className="px-1 text-xs text-fg-subtle">
            Results for every parameter are created automatically. You can also enter them later from the <Link href="/admin/lab" className="font-medium text-accent hover:underline">worklist</Link>.
          </p>
        </aside>
      </div>
    </form>
  );
}

/** The box after (or before) `from` in the form, skipping hidden ones and anything that is not a Tab stop. */
function nextBox(form: HTMLElement, from: HTMLElement, back = false): HTMLElement | null {
  const boxes = [...form.querySelectorAll<HTMLElement>("input:not([type=hidden]):not([disabled]), select:not([disabled]), textarea:not([disabled]), #rg-doctor")].filter(
    (x) => x.offsetParent !== null && x.tabIndex !== -1,
  );
  // By position, so it also works from a ticked test, which is not a stop itself.
  const side = back ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING;
  const there = boxes.filter((x) => from.compareDocumentPosition(x) & side);
  return (back ? there[there.length - 1] : there[0]) ?? null;
}

/** Focuses a box, selects what is in it (as the browser's own Tab does) and scrolls the page along with it. */
function goToBox(el: HTMLElement) {
  el.focus({ preventScroll: true });
  if (el instanceof HTMLInputElement) el.select();
  requestAnimationFrame(() => {
    if (document.activeElement !== el) return;
    const top = (document.querySelector(".staff-shell header")?.getBoundingClientRect().bottom ?? 0) + 12;
    const bottom = window.innerHeight - 12;
    const r = el.getBoundingClientRect();
    let by = 0;
    // The tests box brings its whole list into view, not only itself.
    if (el.id === "rg-tests") by = (document.getElementById("rg-tests-card")?.getBoundingClientRect().top ?? r.top) - top;
    else if (r.top < top || r.bottom > bottom) by = (r.top + r.bottom) / 2 - (top + bottom) / 2;
    if (!by) return;
    // At once, not gliding: typing straight after Tab would stop a glide partway.
    window.scrollBy({ top: by, behavior: "instant" });
  });
}

/** The "Existing patients" list under the name and mobile boxes. */
function PatientHits({ hits, active, onActive, onPick, footer }: { hits: QuickPerson[]; active: number; onActive: (i: number) => void; onPick: (h: QuickPerson) => void; footer: string }) {
  return (
    <ul role="listbox" aria-label="Existing patients" className="absolute inset-x-0 top-full z-30 mt-1 overflow-hidden rounded-lg border border-line bg-surface p-1 shadow-lg">
      <li className="px-2.5 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Existing patients</li>
      {hits.map((h, i) => (
        <li
          key={h.key}
          role="option"
          aria-selected={active === i}
          onMouseEnter={() => onActive(i)}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onPick(h)}
          className={`flex cursor-pointer items-center justify-between gap-3 rounded-md px-2.5 py-2 text-sm ${active === i ? "bg-surface-muted" : ""}`}
        >
          <span className="min-w-0">
            <span className="block truncate font-medium text-fg">{h.name}</span>
            <span className="block truncate text-xs text-fg-subtle">{h.detail || "No details yet"}</span>
          </span>
          <span className="shrink-0 text-right text-xs text-fg-subtle">{countText(h.visits, h.reports)}</span>
        </li>
      ))}
      <li className="px-2.5 pb-1.5 pt-1 text-xs text-fg-subtle">{footer}</li>
    </ul>
  );
}
