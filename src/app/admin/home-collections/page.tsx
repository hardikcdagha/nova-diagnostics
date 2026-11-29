"use client";

import { FlaskConical } from "lucide-react";
import { Button } from "@/components/ds";
import { AppointmentPanel, appointmentAttention } from "@/components/admin/AppointmentPanel";
import { RequestQueue } from "@/components/admin/RequestQueue";
import { formatDateOnly } from "@/lib/format";
import type { HomeCollectionRequest } from "@/lib/supabase/types";

export default function HomeCollectionsPage() {
  return (
    <RequestQueue<HomeCollectionRequest>
      kind="home"
      description="Home visit requests from the website. Confirm a date, time and address, then let the patient know."
      fileBucket="home-collection-prescriptions"
      searchText={(r) => `${r.area_location} ${r.test_package_required ?? ""} ${r.confirmed_address ?? ""}`}
      summary={(r) => (
        <>
          {r.area_location}
          {r.confirmed_date
            ? ` · Visit ${formatDateOnly(r.confirmed_date, { day: "numeric", month: "short" })}${r.confirmed_time_slot ? `, ${r.confirmed_time_slot}` : ""}`
            : r.preferred_date
              ? ` · Asked for ${formatDateOnly(r.preferred_date, { day: "numeric", month: "short" })}`
              : ""}
          {r.test_package_required ? ` · ${r.test_package_required}` : ""}
        </>
      )}
      attention={appointmentAttention}
      details={(r) => [
        { label: "Area", value: r.area_location },
        r.full_address ? { label: "Address given", value: r.full_address } : null,
        { label: "Asked for", value: [r.preferred_date ? formatDateOnly(r.preferred_date) : null, r.preferred_time_slot].filter(Boolean).join(" · ") || "Any time" },
        r.test_package_required ? { label: "Tests", value: r.test_package_required } : null,
        r.fasting_preference ? { label: "Fasting", value: r.fasting_preference } : null,
        r.notes ? { label: "Patient's note", value: <span className="whitespace-pre-wrap">{r.notes}</span> } : null,
      ]}
      extra={(r, helpers) => (
        <>
          <AppointmentPanel key={r.id} row={r} helpers={helpers} />
          <div className="mt-4 flex flex-col gap-2 rounded-lg border border-line bg-canvas p-4">
            <p className="text-sm font-semibold text-fg">Sample collected?</p>
            <p className="text-sm text-fg-muted">Register the patient in Nova Lab with these details filled in, then bill and print labels.</p>
            <Button href={`/admin/lab/register/?home=${r.id}`} size="sm" icon={<FlaskConical />} className="self-start">
              Register in Nova Lab
            </Button>
          </div>
        </>
      )}
    />
  );
}
