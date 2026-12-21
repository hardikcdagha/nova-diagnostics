import { useEffect, useState, type ComponentProps } from "react";
import { ManageBooking } from "@/components/booking/Windows";
import { patientSupabase as client } from "@/lib/supabase/patientClient";
type Booking = ComponentProps<typeof ManageBooking>["booking"] & {
  full_name: string;
  preferred_date: string;
  preferred_time_slot: string;
  confirmed_date?: string;
  confirmed_time_slot?: string;
};
type Payment = { booking_id: string; total: number; paid: number };
export default function Bookings({ owner }: { owner: string }) {
  const [rows, set] = useState<Booking[]>([]),
    [payments, receipts] = useState<Payment[]>([]),
    [message, notify] = useState("Loading appointments…");
  useEffect(() => {
    let live = true;
    Promise.all([
      client
        .from("home_collection_requests")
        .select(
          "id,online_reference,window_id,change_before,pincode,full_name,preferred_date,preferred_time_slot,confirmed_date,confirmed_time_slot,status,visit_mode,booking_quote",
        )
        .eq("account_user_id", owner)
        .order("created_at", { ascending: false })
        .limit(50),
      client.rpc("nova_payments"),
    ]).then(([bookings, bills]) => {
      if (!live) return;
      set(bookings.data || []);
      receipts(bills.data || []);
      notify(
        bookings.error
          ? "Could not load appointments."
          : !bookings.data?.length
            ? "No bookings linked to this account."
            : bills.error
              ? "Balances unavailable."
              : "Latest 50 bookings · times in India",
      );
    });
    return () => {
      live = false;
    };
  }, [owner]);
  const inr = (n: number) =>
    Number(n).toLocaleString("en-IN", { style: "currency", currency: "INR" });
  return (
    <section>
      <h2>Appointments & payments</h2>
      <p>{message}</p>
      {rows.map((r) => {
        const bill = payments.find((b) => b.booking_id === r.id);
        return (
          <details className="panel metrics" key={r.id}>
            <summary>
              {r.confirmed_date || r.preferred_date} · {r.full_name} ·{" "}
              {r.status}
            </summary>
            <p>
              {r.visit_mode === "lab" ? "Lab visit" : "Home collection"} ·{" "}
              {r.confirmed_time_slot || r.preferred_time_slot}
            </p>
            {bill && (
              <p>
                Invoice {inr(bill.total)} · Paid {inr(bill.paid)} · Balance{" "}
                {inr(bill.total - bill.paid)}
              </p>
            )}
            <ManageBooking booking={r} />
          </details>
        );
      })}
    </section>
  );
}
