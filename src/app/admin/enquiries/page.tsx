"use client";

import { StaffProposal } from "@/components/admin/StaffProposal";
import { RequestQueue } from "@/components/admin/RequestQueue";
import type { ContactEnquiry } from "@/lib/supabase/types";

export default function EnquiriesPage() {
  return (
    <RequestQueue<ContactEnquiry>
      kind="enquiry"
      description="Booking requests and questions from the website contact form."
      extra={(r)=><StaffProposal key={r.id} id={r.id}/>}
      searchText={(r) => `${r.id} ${r.inquiry_type ?? ""} ${r.message ?? ""}`}
      summary={(r) => (
        <>
          {r.inquiry_type ?? "Enquiry"}
          {r.message ? ` · ${r.message}` : ""}
        </>
      )}
      details={(r) => [
        { label: "Reason", value: r.inquiry_type ?? "Not given" },
        { label: "Message", value: r.message ? <span className="whitespace-pre-wrap">{r.message}</span> : "No message" },
      ]}
    />
  );
}
