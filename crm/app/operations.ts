import type { Item } from "./model";
const orders = [
  ["Bookings", "home-collections"],
  ["Enquiries", "enquiries"],
  ["Prescriptions", "prescription-requests"],
  ["Patient register", "lab/patients"],
  ["New order", "lab/register"],
  ["Orders & reports", "reports"],
  ["Upload report", "reports/upload"],
];
const laboratory = [
  ["Collection", "lab/collection"],
  ["Lab queue", "lab"],
  ["Review", "lab/review"],
  ["Worksheet", "lab/worksheet"],
  ["Critical calls", "lab/critical"],
  ["Quality control", "lab/qc"],
  ["Doctors", "lab/doctors"],
  ["Referrals", "lab/referrals"],
  ["Daybook", "lab/daybook"],
  ["Inventory", "lab/inventory"],
  ["Tests & pricing", "lab/master"],
  ["Insights", "lab/insights"],
];
export function operationsFor(r: Item): string[][] {
  const id = encodeURIComponent(r.id);
  const links: Record<string, string[][]> = {
    home: [["Manage appointment", "/admin/home-collections/?id=" + id]],
    prescription: [
      ["Manage request", "/admin/prescription-requests/?id=" + id],
    ],
    enquiry: [["Reply or propose tests", "/admin/enquiries/?id=" + id]],
    doctors: [
      ["Doctor activity", "/admin/lab/doctors/view/?id=" + id],
      ["Manage doctors", "/admin/lab/doctors/"],
    ],
    patients: [["Manage patient", "/admin/lab/patients/?p=" + id]],
    visits: [["Order, payment & results", "/admin/lab/visit/?id=" + id]],
    bills: [
      [
        "View bill or record payment",
        "/admin/lab/visit/?id=" + encodeURIComponent(r.details.visit_id),
      ],
    ],
    catalogue: [["Manage tests & pricing", "/admin/lab/master/"]],
    centres: [["Manage centres", "/admin/lab/master/"]],
    staff: [["Manage staff", "/admin/users/"]],
  };
  return links[r.kind] || [];
}

export function operationGroups(admin: boolean) {
  return {
    orders,
    laboratory,
    administration: admin
      ? [
          ["Staff access", "users"],
          ["Audit log", "activity"],
        ]
      : [],
  };
}
