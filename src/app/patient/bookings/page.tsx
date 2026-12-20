"use client";

/**
 * /patient/bookings — home-collection bookings made from this account.
 * Row security returns only rows linked to the signed-in account.
 */

import { useEffect, useState } from "react";
import { CalendarCheck, CalendarClock, MessageCircle } from "lucide-react";
import { Alert, Badge, Button, Card, EmptyState, Skeleton } from "@/components/ds";
import { AccountFrame } from "@/components/patient/AccountFrame";
import { usePatientSession } from "@/components/patient/usePatientSession";
import { patientSupabase as db } from "@/lib/supabase/patientClient";
import { getWhatsappUrl } from "@/lib/utils";

type Booking = {
  id: string;
  full_name: string;
  preferred_date: string | null;
  preferred_time_slot: string | null;
  confirmed_date: string | null;
  confirmed_time_slot: string | null;
  test_package_required: string | null;
  area_location: string;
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

const day = (iso: string | null) => (iso ? new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }) : "");

export default function BookingsPage() {
  const { user } = usePatientSession();
  const [rows, setRows] = useState<Booking[] | null>(null);

  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!user) return;
    let live = true;
    void (async () => {
      const { data, error } = await db
        .from("home_collection_requests")
        .select("id, full_name, preferred_date, preferred_time_slot, confirmed_date, confirmed_time_slot, test_package_required, area_location, status, created_at")
        .eq("account_user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(50);
      if (!live) return;
      setFailed(!!error);
      if (!error) setRows((data ?? []) as Booking[]);
    })();
    return () => { live = false; };
  }, [user, attempt]);

  const upcoming = (rows ?? []).filter((b) => !["Completed", "Cancelled", "No Response", "Sample Collected"].includes(b.status));
  const past = (rows ?? []).filter((b) => !upcoming.includes(b));

  return (
    <AccountFrame
      user={user}
      title="Bookings"
      description="Home collections you've booked while signed in."
      actions={
        <Button className="lg:hidden" size="sm" href="/book/" icon={<CalendarCheck />}>
          Book a test
        </Button>
      }
    >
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
            description="Book a home collection while signed in and it will show here, with its status."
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
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-sm font-semibold text-fg">{title}</h2>
      <ul className="flex flex-col gap-3">
        {rows.map((b) => {
          const st = STATUS[b.status] ?? { label: b.status, tone: "neutral" as const };
          const when = b.confirmed_date ? `${day(b.confirmed_date)}, ${b.confirmed_time_slot ?? ""}` : `${day(b.preferred_date)}${b.preferred_time_slot ? `, ${b.preferred_time_slot}` : ""}`;
          return (
            <li key={b.id}>
              <Card className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-semibold text-fg">{when || "Date to be confirmed"}</p>
                    <Badge tone={st.tone}>{st.label}</Badge>
                  </div>
                  <p className="mt-1 text-sm text-fg-muted">
                    {b.full_name} · {b.test_package_required ?? "Tests to be advised"}
                  </p>
                  <p className="text-xs text-fg-subtle">{b.area_location}</p>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<MessageCircle />}
                  href={getWhatsappUrl(`Hello Nova Diagnostics, about my home collection booking for ${b.full_name} (${when}).`)}
                >
                  Ask on WhatsApp
                </Button>
              </Card>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
