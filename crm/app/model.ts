import { org, industry, currency, zone, nova } from "./tenant";
export { org } from "./tenant";
import { QUEUES } from "../../src/lib/staff";
import { createClient } from "@supabase/supabase-js";
import { staffSupabase } from "@/lib/supabase/staffClient";
export const db = nova
  ? staffSupabase
  : createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      { auth: { storageKey: org + "-crm-v1", detectSessionInUrl: false } },
    );

export const day = () =>
  new Date().toLocaleDateString("sv-SE", { timeZone: zone });
export const money = (n: number) =>
  n.toLocaleString("en-IN", {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
  });
export type Item = {
  id: string;
  kind: string;
  title: string;
  stage: string;
  details: Record<string, string>;
  due?: string | null;
  owner_name?: string | null;
  amount?: number | null;
  related?: string | null;
  archived?: boolean;
  updated_at?: string;
};
export const key = (r: Item) => r.kind + ":" + r.id;
type Module = {
  label: string;
  stages: string[];
  fields: string[];
  value?: boolean;
  admin?: boolean;
};
const moduleOf = (
  label: string,
  stages: string,
  fields: string,
  value = false,
  admin = false,
): Module => ({
  label,
  stages: stages.split("|"),
  fields: fields.split("|").filter(Boolean),
  value,
  admin,
});
const people = "Phone|Email|Company|City|Source";
const work = "Open|In progress|Waiting|Completed";
export const modules: Record<string, Module> = {
  leads: moduleOf(
    "Leads",
    "New|Contacted|Qualified|Converted|Lost",
    people + "|Interest|Score",
    true,
  ),
  contacts: moduleOf(
    "Contacts",
    "Active|Inactive",
    people + "|Job title|Segment",
  ),
  companies: moduleOf(
    "Companies",
    "Prospect|Client|Partner|Inactive",
    "Industry|Phone|Email|Address|Website|Tax ID",
  ),
  deals: moduleOf(
    "Pipeline",
    "Discovery|Proposal|Negotiation|Won|Lost",
    "Probability %|Product|Source|Lost reason",
    true,
  ),
  tasks: moduleOf("Tasks", work, "Priority|Reminder time|Repeat"),
  events: moduleOf(
    "Appointments",
    "Scheduled|Confirmed|Completed|Cancelled",
    "Time|Location|Attendees",
  ),
  calls: moduleOf(
    "Communications",
    "Draft|Logged|Follow-up|Resolved",
    "Channel|Phone|Email|Direction|Outcome|Body",
  ),
  campaigns: moduleOf(
    "Campaigns",
    "Draft|Approved|Running|Completed",
    "Channel|Audience|Start date|Responses|Conversions|Body",
    true,
  ),
  support: moduleOf("Support tickets", work, "Priority|Category|Resolution"),
  products: moduleOf(
    "Products",
    "Active|Inactive",
    "SKU|Category|Unit|Tax %",
    true,
  ),
  quotes: moduleOf(
    "Quotations",
    "Draft|Proposed|Accepted|Declined|Expired",
    "Customer|Line items|Terms|Discount",
    true,
  ),
  invoices: moduleOf(
    "CRM invoices",
    "Draft|Issued|Part paid|Paid|Void",
    "Customer|Line items|Terms|Amount received",
    true,
  ),
  payments: moduleOf(
    "CRM payments",
    "Pending|Received|Refunded",
    "Method|Reference",
    true,
  ),
  documents: moduleOf(
    "Documents",
    "Draft|Current|Superseded",
    "Secure URL|Version|Category",
  ),
  subscriptions: moduleOf(
    "Service plans",
    "Trial|Active|Paused|Expired|Cancelled",
    "Customer|Plan|Billing period|Start date|Reference",
    true,
  ),
  projects: moduleOf("Projects", work, "Milestone|Dependencies|Team", true),
  team: moduleOf(
    "Team directory",
    "Active|Inactive",
    "Department|Job title|Phone|Email|Branch",
  ),
  branches: moduleOf("Branches", "Active|Inactive", "Address|Phone|Manager"),
  consents: moduleOf(
    "Contact preferences",
    "Unknown|Granted|Declined|Withdrawn",
    "Channel|Purpose|Email|Phone|Evidence|Recorded date",
  ),
  fields: moduleOf("Custom fields", "Active|Disabled", "Module", false, true),
  rules: moduleOf(
    "Automations",
    "Draft|Active|Disabled",
    "Module|When stage becomes|Delay in days",
    false,
    true,
  ),
};
export const healthcare: Record<string, Module> = {
  visitsales: moduleOf(
    "Doctor outreach",
    work,
    "Clinic|Territory|Outcome|Next action",
  ),
  corporate: moduleOf(
    "Corporate accounts",
    "Enquiry|Negotiating|Active|Expired",
    "Phone|Email|Package|Employees|Agreement",
    true,
  ),
  feedback: moduleOf("Patient feedback", work, "Rating|Category|Resolution"),
  recalls: moduleOf(
    "Patient follow-ups",
    work,
    "Reason|Channel|Consent reference",
  ),
};
const industries: Record<string, Record<string, Module>> = {
  healthcare,
  dental: {
    treatment_plans: moduleOf(
      "Treatment plans",
      "Proposed|Approved|Scheduled|Completed",
      "Clinician|Procedure|Appointment reference",
      true,
    ),
    recalls: moduleOf("Recall list", work, "Reason|Channel|Consent reference"),
  },
  it: {
    assets: moduleOf(
      "Managed devices",
      "In service|Maintenance|Retired",
      "Client|Site|Asset tag|Warranty date",
    ),
    incidents: moduleOf(
      "Incidents",
      work,
      "Client|Site|Severity|Asset tag|Resolution",
    ),
    contracts: moduleOf(
      "Service agreements",
      "Draft|Active|Expired",
      "Client|Coverage|Response hours",
      true,
    ),
  },
  property: {
    listings: moduleOf(
      "Listings",
      "Available|Reserved|Sold|Withdrawn",
      "Address|Area|Agent|Property type",
      true,
    ),
    showings: moduleOf(
      "Viewings",
      "Scheduled|Completed|Cancelled",
      "Address|Time|Agent|Feedback",
    ),
  },
  retail: {
    orders: moduleOf(
      "Orders",
      "Received|Packed|Shipped|Delivered|Returned",
      "Customer|SKU|Quantity|Tracking reference",
      true,
    ),
    returns: moduleOf(
      "Returns",
      work,
      "Order reference|Reason|Resolution",
      true,
    ),
  },
};
export const industryModules = Object.hasOwn(industries, industry)
  ? industries[industry]
  : {};
Object.assign(modules, industryModules);
type Feed = {
  label: string;
  table: string;
  name: string;
  fields: string[];
  date?: string;
  amount?: string;
  order: string;
  queue?: keyof typeof QUEUES;
};
function feed(
  label: string,
  table: string,
  name: string,
  fields: string,
  date?: string,
  amount?: string,
  order = "created_at",
  queue?: Feed["queue"],
): Feed {
  return {
    label,
    table,
    name,
    fields: fields.split(","),
    date,
    amount,
    order,
    queue,
  };
}
export const feeds: Record<string, Feed> = !nova
  ? {}
  : {
      enquiry: feed(
        "Enquiries",
        "contact_enquiries",
        "full_name",
        "mobile,email,inquiry_type,message,status,updated_at",
        undefined,
        undefined,
        "created_at",
        "enquiry",
      ),
      home: feed(
        "Test bookings",
        "home_collection_requests",
        "full_name",
        "mobile,email,visit_mode,area_location,preferred_date,preferred_time_slot,confirmed_date,confirmed_time_slot,assigned_collector,booking_source,status,updated_at",
        "preferred_date",
        undefined,
        "created_at",
        "home",
      ),
      prescription: feed(
        "Prescription requests",
        "prescription_requests",
        "full_name",
        "mobile,email,preferred_service,area_location,status,updated_at",
        undefined,
        undefined,
        "created_at",
        "prescription",
      ),
      patients: feed(
        "Patients",
        "patients",
        "full_name",
        "mobile,email,source,last_seen_at",
      ),
      doctors: feed(
        "Referring doctors",
        "lab_doctors",
        "name",
        "mobile,email,clinic,qualification,is_active",
      ),
      visits: feed(
        "Lab visits",
        "lab_visits",
        "patient_name",
        "patient_id,doctor_id,doctor_name,lab_no,status,published_at,home_collection_id",
        "visit_date",
      ),
      bills: feed(
        "Lab bills",
        "lab_invoices",
        "bill_no",
        "visit_id,bill_to,account_name,subtotal_inr,discount_inr",
        undefined,
        "total_inr",
      ),
      receipts: feed(
        "Lab payments",
        "lab_payments",
        "mode",
        "invoice_id,reference",
        undefined,
        "amount_inr",
        "received_at",
      ),
      catalogue: feed(
        "Tests & packages",
        "booking_catalogue",
        "name",
        "category,sample_type",
        undefined,
        "price_inr",
        "name",
      ),
      centres: feed("Lab centres", "lab_centres", "name", "is_active"),
      staff: feed(
        "Staff access",
        "staff_users",
        "full_name",
        "email,role,active",
      ),
    };
export const label = (k: string) => modules[k]?.label || feeds[k]?.label || k;
export const size = 40;
export function query(
  kind: string,
  search = "",
  page = 0,
  stage = "",
  archived = false,
  dueFirst = false,
) {
  const f = feeds[kind];
  const name = f?.name || "title";
  const cols = f
    ? [
        ...new Set(
          [
            kind === "catalogue" ? "code" : "id",
            name,
            ...f.fields,
            f.order,
            f.date,
            f.amount,
          ].filter(Boolean),
        ),
      ].join(",")
    : "*";
  let q = db.from(f?.table || "crm_records").select(cols, { count: "exact" });
  if (!f) q = q.eq("workspace", org).eq("kind", kind).eq("archived", archived);
  if (dueFirst) q = q.order("due", { ascending: true, nullsFirst: false });
  if (stage) q = q.eq(f ? "status" : "stage", stage);
  const term = search.trim().replace(/[^\p{L}\p{N} @.+-]/gu, "");
  if (term) {
    const fields = [
      name,
      ...(f
        ? f.fields.filter((x) =>
            ["mobile", "email", "clinic", "doctor_name"].includes(x),
          )
        : [
            "owner_name",
            "details->>Phone",
            "details->>Email",
            "details->>Company",
          ]),
    ];
    q = q.or(fields.map((x) => x + ".ilike.*" + term + "*").join(","));
  }
  return q
    .order(f?.order || "updated_at", { ascending: kind === "catalogue" })
    .order(kind === "catalogue" ? "code" : "id")
    .range(page * size, page * size + size - 1);
}
export function item(kind: string, row: Record<string, string>): Item {
  const f = feeds[kind];
  if (!f) return row as unknown as Item;
  return {
    kind,
    id: String(row.id ?? row.code),
    title: String(row[f.name] || row.email || row.code || "Unnamed"),
    stage:
      row.status ||
      row.role ||
      (String(row.is_active ?? row.active) === "false" ? "Inactive" : "Active"),
    due: row.confirmed_date || (f.date ? row[f.date] : null),
    amount: f.amount && row[f.amount] != null ? Number(row[f.amount]) : null,
    details: row,
    updated_at: row.updated_at,
  };
}
export const stages = (kind: string) =>
  modules[kind]?.stages ||
  (feeds[kind]?.queue && QUEUES[feeds[kind].queue!].statuses) ||
  [];
export function blank(kind: string, owner_name: string): Item {
  return {
    kind,
    id: "",
    title: "",
    stage: modules[kind].stages[0],
    details: {},
    owner_name,
  };
}
