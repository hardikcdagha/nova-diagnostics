import type { Flag, RangeRow, Sex } from "./logic";

export type ResultType = "numeric" | "text" | "option" | "memo" | "calculated";

export type LabRange = RangeRow & { id: string; parameter_id: string };

export type LabParameter = {
  id: string;
  code: string;
  name: string;
  print_name: string | null;
  department: string;
  result_type: ResultType;
  unit: string | null;
  decimals: number;
  options: string[];
  default_value: string | null;
  formula: string | null;
  method: string | null;
  specimen: string | null;
  interpretation: string | null;
  is_active: boolean;
  sort_order: number;
  lab_reference_ranges?: LabRange[];
};

export type LabPanel = {
  id: string;
  code: string;
  name: string;
  department: string;
  interpretation: string | null;
  new_page: boolean;
  is_active: boolean;
  sort_order: number;
  lab_panel_parameters?: Array<{ parameter_id: string; position: number; subheading: string | null }>;
};

export type LabTest = {
  id: string;
  code: string;
  name: string;
  category: string | null;
  sample_type: string | null;
  container: string | null;
  tat_hours: number | null;
  price_inr: number;
  referral_pct: number | null;
  catalogue_slug: string | null;
  is_active: boolean;
  sort_order: number;
  lab_test_components?: Array<{ id?: string; panel_id: string | null; parameter_id: string | null; position: number }>;
  lab_test_prices?: Array<{ price_list_id: string; price_inr: number }>;
};

export type LabDoctor = {
  id: string;
  name: string;
  qualification: string | null;
  clinic: string | null;
  mobile: string | null;
  email: string | null;
  referral_pct: number | null;
  /** Starts this referrer's lab numbers (SH gives SH-00001); null uses NV. Missing until its migration is applied. */
  lab_prefix?: string | null;
  is_active: boolean;
};

export type LabPriceList = { id: string; name: string; is_default: boolean };
export type LabCentre = { id: string; name: string; price_list_id: string | null; is_active: boolean };

export type VisitStatus = "registered" | "collected" | "in_progress" | "ready" | "published" | "cancelled";

export type LabVisit = {
  id: string;
  lab_no: string;
  visit_date: string;
  patient_id: string | null;
  patient_name: string;
  age_years: number | null;
  age_months: number | null;
  age_days: number | null;
  sex: Sex;
  mobile: string | null;
  email: string | null;
  address: string | null;
  doctor_id: string | null;
  doctor_name: string | null;
  centre_id: string | null;
  sample_source: "lab" | "home" | "outside";
  home_collection_id: string | null;
  priority: "routine" | "urgent";
  collected_at: string | null;
  clinical_notes: string | null;
  /** Missing until its migration is applied. */
  date_of_birth?: string | null;
  /** The referring doctor's cut kept on the order. Null: worked out from their rates. Missing until its migration is applied. */
  referral_fee_inr?: number | null;
  status: VisitStatus;
  report_id: string | null;
  published_at: string | null;
  updated_at: string;
  created_at: string;
};

export type LabVisitTest = {
  id: string;
  visit_id: string;
  test_id: string;
  test_name: string;
  price_inr: number;
  status: "ordered" | "cancelled";
  position: number;
};

export type ResultStatus = "pending" | "entered" | "verified";

export type LabResult = {
  id: string;
  visit_id: string;
  visit_test_id: string;
  parameter_id: string;
  panel_id: string | null;
  position: number;
  value_text: string | null;
  value_num: number | null;
  unit: string | null;
  ref_low: number | null;
  ref_high: number | null;
  ref_text: string | null;
  flag: Flag;
  comment: string | null;
  status: ResultStatus;
  entered_at: string | null;
  verified_by: string | null;
  verified_at: string | null;
};

export type LabInvoice = {
  id: string;
  visit_id: string;
  bill_no: string;
  price_list_id: string | null;
  subtotal_inr: number;
  discount_inr: number;
  discount_note: string | null;
  total_inr: number;
  bill_to: "patient" | "account";
  account_name: string | null;
  created_at: string;
};

export type PaymentMode = "cash" | "upi" | "card" | "cheque" | "bank" | "other";

export type LabPayment = {
  id: string;
  invoice_id: string;
  amount_inr: number;
  mode: PaymentMode;
  reference: string | null;
  received_at: string;
};

export const PAYMENT_MODES: Array<{ value: PaymentMode; label: string }> = [
  { value: "cash", label: "Cash" },
  { value: "upi", label: "UPI" },
  { value: "card", label: "Card" },
  { value: "cheque", label: "Cheque" },
  { value: "bank", label: "Bank transfer" },
  { value: "other", label: "Other" },
];

export const VISIT_STATUS: Record<VisitStatus, { label: string; tone: "neutral" | "info" | "warning" | "accent" | "success" | "danger" }> = {
  registered: { label: "Registered", tone: "neutral" },
  collected: { label: "Sample collected", tone: "info" },
  in_progress: { label: "Results in progress", tone: "warning" },
  ready: { label: "Ready to publish", tone: "accent" },
  published: { label: "Published", tone: "success" },
  cancelled: { label: "Cancelled", tone: "danger" },
};

export const DEPARTMENTS = ["Haematology", "Biochemistry", "Clinical pathology", "Serology", "Immunology", "Hormones", "Microbiology", "Histopathology", "General"];
