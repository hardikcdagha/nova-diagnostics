"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  CalendarDays,
  FileText,
  Users,
  ShoppingCart,
  MapPin,
  LineChart,
  ShieldCheck,
} from "lucide-react";
import { AccountFrame } from "@/components/patient/AccountFrame";
import { usePatientSession } from "@/components/patient/usePatientSession";
import { useVisit } from "@/components/VisitSelection";
import { Button, Card, Skeleton } from "@/components/ds";
import { patientSupabase as db } from "@/lib/supabase/patientClient";
import { inr } from "@/lib/booking";
import { today } from "@/components/patient/profile";

const links = [
  ["Bookings", "/patient/bookings/", CalendarDays],
  ["Reports", "/patient/dashboard/", FileText],
  ["Family members", "/patient/family/", Users],
  ["Saved addresses", "/patient/addresses/", MapPin],
  ["Trends", "/patient/trends/", LineChart],
  ["Privacy and data", "/patient/privacy/", ShieldCheck],
] as const;
type NextVisit = {
  confirmed_date: string;
  confirmed_time_slot: string;
  visit_mode: string;
  booking_quote: { total: number | null } | null;
};
export default function Overview() {
  const { user } = usePatientSession();
  const cart = useVisit();
  const [next, setNext] = useState<NextVisit | null | undefined>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!user) return;
    let live = true;
    void db
      .from("home_collection_requests")
      .select("confirmed_date,confirmed_time_slot,visit_mode,booking_quote")
      .eq("account_user_id", user.id)
      .eq("status", "Confirmed")
      .gte("confirmed_date", today())
      .order("confirmed_date")
      .limit(1)
      .then(({ data, error }) => {
        if (live) {
          setFailed(!!error);
          setNext(data?.[0] ?? null);
        }
      });
    return () => {
      live = false;
    };
  }, [user]);
  return (
    <AccountFrame
      user={user}
      title="My account"
      actions={
        <Button size="sm" href="/patient/profile/">
          Edit profile
        </Button>
      }
    >
      {!user ? (
        <Skeleton className="h-48" />
      ) : (
        <>
          <Card>
            <h2 className="text-lg font-semibold">Your next appointment</h2>
            {failed ? (
              <p>
                Couldn’t load appointments. <Link href="/patient/bookings/">Check bookings</Link>
              </p>
            ) : next === undefined ? (
              <Skeleton className="h-12" />
            ) : next ? (
              <Link className="block py-3" href="/patient/bookings/">
                {next.visit_mode === "lab" ? "Lab visit" : "Home collection"} ·{" "}
                {new Date(next.confirmed_date + "T00:00:00Z").toLocaleDateString("en-IN", {
                  dateStyle: "medium",
                  timeZone: "UTC",
                })}{" "}
                · {next.confirmed_time_slot} IST
                {next.booking_quote?.total != null && (
                  <span className="block text-accent">Booking estimate {inr(next.booking_quote.total)}</span>
                )}
              </Link>
            ) : (
              <p className="mt-2 text-fg-muted">
                No confirmed appointments yet.{" "}
                <Link href="/patient/bookings/" className="text-accent">
                  Check requests
                </Link>
              </p>
            )}
            <div className="mt-5 flex flex-wrap gap-3">
              <Button href={cart.selected.length ? "/book/" : "/tests/"} icon={<ShoppingCart />}>
                {cart.selected.length ? "Resume booking (" + cart.selected.length + ")" : "Find a test"}
              </Button>
              <Button variant="secondary" href="/patient/dashboard/">
                My reports
              </Button>
            </div>
          </Card>
          <div className="grid gap-x-6 sm:grid-cols-2">
            {links.map(([label, href, Icon]) => (
              <Link key={href} href={href} className="flex items-center gap-3 border-b border-line py-5">
                <Icon size={19} className="text-accent" />
                {label}
                <ArrowUpRight size={16} className="ml-auto" />
              </Link>
            ))}
          </div>
        </>
      )}
    </AccountFrame>
  );
}
