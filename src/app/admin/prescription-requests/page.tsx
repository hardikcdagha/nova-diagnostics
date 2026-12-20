"use client";

import { StaffProposal } from "@/components/admin/StaffProposal";
import { RequestQueue } from "@/components/admin/RequestQueue";
import type { PrescriptionRequest } from "@/lib/supabase/types";

export default function PrescriptionRequestsPage() {
  return (
    <RequestQueue<PrescriptionRequest>
      kind="prescription"
      description="Prescriptions uploaded on the website. Read the file, contact the patient with the tests and book them in."
      fileBucket="prescriptions"
      extra={(r)=><StaffProposal key={r.id} id={r.id}/>}
      searchText={(r) => `${r.id} ${r.preferred_service ?? ""} ${r.notes ?? ""} ${r.area_location ?? ""}`}
      summary={(r) => (
        <>
          {r.prescription_file_path ? "Prescription attached" : "No file"}
          {r.preferred_service ? ` · Contact by ${r.preferred_service.toLowerCase()}` : ""}
          {r.notes ? ` · “${r.notes}”` : ""}
        </>
      )}
      details={(r) => [
        r.preferred_service ? { label: "Contact by", value: r.preferred_service } : null,
        r.area_location ? { label: "Area", value: r.area_location } : null,
        r.notes ? { label: "Patient's note", value: <span className="whitespace-pre-wrap">{r.notes}</span> } : null,
      ]}
    />
  );
}
