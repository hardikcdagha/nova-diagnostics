"use client";

/**
 * /patient/bookings — test bookings made from this account.
 * Row security returns only rows linked to the signed-in account.
 */

import { useRouter } from "next/navigation";
import { useVisit } from "@/components/VisitSelection";
import { slugFor, inr, type BookingQuote, type VisitMode } from "@/lib/booking";
import { PatientReviews } from "@/components/booking/Reviews";
import { ManageBooking } from "@/components/booking/Windows";
import { today } from "@/components/patient/profile";
import { Quote } from "@/components/booking/Quote";
import { useEffect, useState } from "react";
import { CalendarCheck, CalendarClock, MessageCircle, RotateCcw, Home, Building2 } from "lucide-react";
import { Alert, Badge, Button, Card, EmptyState, Skeleton } from "@/components/ds";
import { AccountFrame } from "@/components/patient/AccountFrame";
import { usePatientSession } from "@/components/patient/usePatientSession";
import { patientSupabase as db } from "@/lib/supabase/patientClient";
import { getWhatsappUrl } from "@/lib/utils";

type Booking = {
  online_reference:string|null;window_id:string|null;change_before:string|null;pincode:string|null;
  id: string;
  payment?:{total:number;paid:number};
  full_name: string;
  preferred_date: string | null;
  preferred_time_slot: string | null;
  confirmed_date: string | null;
  confirmed_time_slot: string | null;
  test_package_required: string | null;
  area_location: string;
  visit_mode: VisitMode | null;
  booking_quote: BookingQuote | null;
  confirmed_address: string | null;
  confirmed_test_package: string | null;
  patient_instructions: string | null;
  fasting_instructions: string | null;
  status: string;
  created_at: string;
};

const STATUS: Record<string, { label: string; tone: "neutral" | "info" | "success" | "warning" | "danger" | "accent" }> = {
  New: { label: "Requested", tone: "info" },
  Viewed: { label: "Requested", tone: "info" },
  Called: { label: "We called you", tone: "info" },
  Confirmed: { label: "Confirmed", tone: "accent" },
  "Sample Collected": { label: "Sample collected", tone: "success" },
  Completed: { label: "Completed", tone: "success" },
  Cancelled: { label: "Cancelled", tone: "neutral" },
  "No Response": { label: "Couldn't reach you", tone: "warning" },
};

const day = (iso: string | null) => (iso ? new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "");

export default function BookingsPage() {
  const { user } = usePatientSession();
  const [history, setHistory] = useState<{ owner: string; rows: Booking[] } | null>(null);
  const rows = history?.owner === user?.id ? history?.rows : null;

  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!user) return;
    let live = true;
    void (async () => {
      const { data, error } = await db
        .from("home_collection_requests")
        .select("id, online_reference, window_id, change_before, pincode, full_name, preferred_date, preferred_time_slot, confirmed_date, confirmed_time_slot, test_package_required, area_location, status, created_at, visit_mode, booking_quote, confirmed_address, confirmed_test_package, patient_instructions, fasting_instructions")
        .eq("account_user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(50);
      const {data:payments}=await db.rpc("nova_payments");
      if (!live) return;
      setFailed(!!error);
      if (!error) setHistory({ owner: user.id, rows: ((data ?? []) as Booking[]).map(row=>({...row,payment:payments?.find((b:{booking_id:string})=>b.booking_id===row.id)})) });
    })();
    return () => { live = false; };
  }, [user, attempt]);

  const upcoming = (rows ?? []).filter((b) => !["Completed", "Cancelled", "No Response", "Sample Collected"].includes(b.status) && (!b.confirmed_date||b.confirmed_date>=today())).sort((a,b)=>(a.confirmed_date||a.preferred_date||"").localeCompare(b.confirmed_date||b.preferred_date||""));
  const past = (rows ?? []).filter((b) => !upcoming.includes(b));

  return (
    <AccountFrame
      user={user}
      title="Bookings"
      description="Track lab visits and home collections for you and your family."
      actions={
        <Button className="lg:hidden" size="sm" href="/book/" icon={<CalendarCheck />}>
          Book a test
        </Button>
      }
    >
      {user&&<PatientReviews key={user.id} owner={user.id}/>}
      {failed ? (
        <Alert tone="warning">
          We couldn’t load your bookings.
          <Button className="ml-2" size="sm" variant="secondary" onClick={() => { setFailed(false); setAttempt(n => n + 1); }}>Try again</Button>
        </Alert>
      ) : !rows ? (
        <Skeleton className="h-48 w-full" />
      ) : rows.length === 0 ? (
        <Card padded={false}>
          <EmptyState
            icon={<CalendarClock />}
            title="No bookings yet"
            description="Choose a test and book a lab visit or free home collection while signed in."
          />
        </Card>
      ) : (
        <>
          {upcoming.length ? <List title="Upcoming" rows={upcoming} /> : null}
          {past.length ? <List title="Earlier" rows={past} /> : null}
        </>
      )}
      <p className="text-sm text-fg-subtle">Bookings made by phone, WhatsApp or before you signed in don&apos;t appear here.</p>
    </AccountFrame>
  );
}

function List({ title, rows }: { title: string; rows: Booking[] }) {
  const { save,ready } = useVisit();
  const router = useRouter();
  return (
    <section className="flex min-w-0 flex-col gap-3">
      <h2 className="text-sm font-semibold text-fg">{title}</h2>
      <ul className="flex flex-col gap-3">
        {rows.map((b) => {
          const st = STATUS[b.status] ?? { label: b.status, tone: "neutral" as const };
          const confirmed = !!b.window_id || ["Confirmed", "Sample Collected", "Completed"].includes(b.status);
          const when = [day(confirmed ? b.confirmed_date || b.preferred_date : b.preferred_date),
            confirmed ? b.confirmed_time_slot || b.preferred_time_slot : b.preferred_time_slot].filter(Boolean).join(" · ");
          const lab = b.visit_mode === "lab";
          const Icon = lab ? Building2 : Home;
          const quote = b.booking_quote;
          const changed = confirmed && b.confirmed_test_package && b.confirmed_test_package !== b.test_package_required;
          return (
            <li key={b.id}>
              <Card className="flex min-w-0 flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="flex items-center gap-2 text-base font-semibold"><Icon className="size-5 text-accent" aria-hidden />
                    {lab ? "Lab visit · Vashi" : "Home collection"}
                  </h3>
                  <Badge tone={st.tone}>{st.label}</Badge>
                </div>
                <div className="grid min-w-0 gap-1 wrap-anywhere">
                  <p className="font-medium text-fg">{when || "Date to be confirmed"}</p>
                  <p className="text-sm text-fg-muted">{b.full_name} · {changed ? b.confirmed_test_package : b.test_package_required || "Tests to be advised"}</p>
                  <p className="text-sm text-fg-muted">{(confirmed && b.confirmed_address) || b.area_location}</p>
                  {confirmed && [b.fasting_instructions, b.patient_instructions].map((line, i) => line && <p key={i} className="mt-1 text-sm">{line}</p>)}
                </div>
                {b.online_reference&&<p className="text-sm wrap-anywhere">Reference · {b.online_reference}</p>}
                {b.payment?<p>Bill {inr(b.payment.total)} · Paid {inr(b.payment.paid)} · Balance {inr(Math.max(0,b.payment.total-b.payment.paid))}</p>:
                 b.status==="Confirmed"&&quote?.total!=null&&!changed?<p>Due {lab?"at reception":"at collection"} · {inr(quote.total)}</p>:null}
                <ManageBooking booking={b}/>
                {quote && <details className="border-y border-line py-1">
                  <summary className="cursor-pointer py-3 text-sm font-medium text-accent">
                    Original estimate · {quote.total === null ? "Confirm price" : inr(quote.total)}
                    {quote.discount > 0 && " · " + inr(quote.discount) + " off"}
                  </summary>
                  <div className="pb-3"><Quote quote={quote} visit={lab ? "lab" : "home"} lines /></div>
                  {changed && <p className="pb-3 text-sm">Your confirmed tests changed. Please check the updated total with the lab.</p>}
                </details>}
                <div className="flex flex-wrap items-center gap-3">
                  {quote && quote.total !== null && !changed && (
                    <Button size="sm" variant="secondary" icon={<RotateCcw />} disabled={!ready} onClick={async () => {
                      if(!await save(old=>({selected:[...new Set([...old.selected,...quote.tests.map(t=>slugFor(t.code))])],prices:{...Object.fromEntries(quote.tests.map(t=>[slugFor(t.code),t.price_inr])),...old.prices}})))return;
                      router.push("/book/?visit=" + (lab ? "lab" : "home"));
                    }}>Book tests again</Button>
                  )}
                  <Button size="sm" variant="secondary" icon={<MessageCircle />}
                    href={getWhatsappUrl("Hello Nova Diagnostics, I have a question about my " + (lab ? "lab visit." : "home collection."))}>
                    Ask the lab
                  </Button>
                </div>
              </Card>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
