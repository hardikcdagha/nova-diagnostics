"use client";

import { useEffect, useState } from "react";
import { staffSupabase } from "@/lib/supabase/staffClient";
import { Schedule } from "@/components/admin/Schedule";
import { ManageBooking } from "@/components/booking/Windows";
import { Quote } from "@/components/booking/Quote";
import { FlaskConical } from "lucide-react";
import { Button } from "@/components/ds";
import { AppointmentPanel, appointmentAttention } from "@/components/admin/AppointmentPanel";
import { RequestQueue } from "@/components/admin/RequestQueue";
import { formatDateOnly } from "@/lib/format";
import type { HomeCollectionRequest } from "@/lib/supabase/types";

export default function HomeCollectionsPage() {
  return (
    <><Schedule/>
    <RequestQueue<HomeCollectionRequest>
      kind="home"
      description="Lab visits and free home collections. Confirmed appointments reserve a staff place automatically."
      fileBucket="home-collection-prescriptions"
      searchText={(r) => `${r.online_reference??""} ${r.assigned_collector??""} ${r.visit_mode === "lab" ? "lab visit" : "home collection"} ${r.area_location} ${r.test_package_required ?? ""} ${r.confirmed_address ?? ""}`}
      summary={(r) => (
        <>
          {r.visit_mode === "lab" ? "Lab visit · Vashi" : "Home · " + r.area_location}
          {r.confirmed_date
            ? ` · Visit ${formatDateOnly(r.confirmed_date, { day: "numeric", month: "short" })}${r.confirmed_time_slot ? `, ${r.confirmed_time_slot}` : ""}`
            : r.preferred_date
              ? ` · Asked for ${formatDateOnly(r.preferred_date, { day: "numeric", month: "short" })}`
              : ""}
          {r.staff_lane && r.status !== "Cancelled" ? " · " + (r.assigned_collector || "Lab " + r.staff_lane) : ""}
          {r.test_package_required ? ` · ${r.test_package_required}` : ""}
        </>
      )}
      attention={appointmentAttention}
      details={(r) => [
        { label: "Visit", value: r.visit_mode === "lab" ? "Lab visit · Vashi" : "Home collection · " + r.area_location },
        r.full_address ? { label: "Address given", value: r.full_address } : null,
        { label: "Asked for", value: [r.preferred_date ? formatDateOnly(r.preferred_date) : null, r.preferred_time_slot].filter(Boolean).join(" · ") || "Any time" },
        r.test_package_required ? { label: "Tests", value: r.test_package_required } : null,
        r.fasting_preference ? { label: "Fasting", value: r.fasting_preference } : null,
        r.notes ? { label: "Patient's note", value: <span className="whitespace-pre-wrap">{r.notes}</span> } : null,
      ]}
      extra={(r, helpers) => (
        <>
          {r.booking_quote && <section className="mb-4 rounded-lg border border-line p-4">
            <h3 className="mb-3 font-semibold">Online estimate</h3>
            <Quote quote={r.booking_quote} visit={r.visit_mode ?? "home"} lines />
            {r.booking_quote.total === null && <p className="mt-2 text-sm">Check unpriced items with the patient before confirming.</p>}
          </section>}
          {r.online_reference&&<><p className="text-sm wrap-anywhere">Reference · {r.online_reference}</p>
          <p>Appointment email · {r.booking_contact_email||"None"}{r.staff_lane && r.status !== "Cancelled" ? " · " + (r.assigned_collector || "Lab " + r.staff_lane) : ""}</p>
          <ManageBooking staff booking={{id:r.id,status:r.status,online_reference:r.online_reference,window_id:r.window_id??null,change_before:r.change_before??null,visit_mode:r.visit_mode??null,pincode:r.pincode??null,booking_quote:r.booking_quote??null}}/></>}
          <AppointmentPanel key={r.id} row={r} helpers={helpers} />
          <Registration key={r.id} row={r} />
        </>
      )}
    /></>
  );
}

function Registration({ row }: { row: HomeCollectionRequest }) {
  const [order, setOrder] = useState<string | null | undefined>(row.visit_mode ? undefined : null);
  useEffect(() => {
    if (!row.visit_mode) return;
    let active = true;
    void staffSupabase.from("lab_visits").select("id").eq("home_collection_id", row.id)
      .neq("status", "cancelled").limit(1).then(({ data, error }) => {
        if (active) setOrder(error ? "unavailable" : data?.[0]?.id ?? null);
      });
    return () => { active = false; };
  }, [row.id, row.visit_mode]);
  if (order === undefined) return <p className="mt-4 text-sm">Checking for an existing order…</p>;
  if (order === "unavailable") return <p className="mt-4 text-sm">Couldn’t check existing orders. Reopen this booking to try again.</p>;
  if (order) return <Button href={`/admin/lab/visit/?id=${order}`} className="mt-4" size="sm" icon={<FlaskConical />}>Open lab order</Button>;
  if (["Cancelled", "Completed", "No Response"].includes(row.status)) return null;
  return (
    <div className="mt-4 flex flex-col gap-2 rounded-lg border border-line bg-canvas p-4">
      <p className="text-sm font-semibold text-fg">{row.visit_mode === "lab" ? "Patient arrived?" : "Sample collected?"}</p>
      <p className="text-sm text-fg-muted">Check the details and tests, then bill and print labels.</p>
      <Button href={`/admin/lab/register/?home=${row.id}`} size="sm" icon={<FlaskConical />} className="self-start">
        Register in Nova Lab
      </Button>
    </div>
  );
}
