import { patientSupabase as db } from "@/lib/supabase/patientClient";
import type { User } from "@supabase/supabase-js";
import { normalizeIndianMobile } from "@/lib/utils";

export type Family = {
  id: string;
  full_name: string;
  date_of_birth: string | null;
  mobile: string | null;
  email: string | null;
  sex: string | null;
  relation: string;
};
export type Address = {
  label: string;
  house: string;
  building: string;
  locality: string;
  landmark: string;
  pincode: string;
};
export const blankAddress: Address = {
  label: "Home",
  house: "",
  building: "",
  locality: "",
  landmark: "",
  pincode: "",
};
export function today() {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Kolkata" }).format(new Date());
}
export function ageAt(birth: string, date = today()) {
  if (!birth || birth > date) return "";
  return String(
    Number(date.slice(0, 4)) - Number(birth.slice(0, 4)) - (date.slice(5) < birth.slice(5) ? 1 : 0),
  );
}
export const titleSex = (v: string | null) => (v ? v.charAt(0).toUpperCase() + v.slice(1).toLowerCase() : "");
const first = (...values: unknown[]) =>
  String(values.find((v) => typeof v === "string" && v.trim()) || "").trim();
type LinkedDefaults = {
  state: "linked" | "ambiguous" | "disconnected" | "unlinked" | "unverified" | "reverify" | "conflict" | "unmatched";
  details?: {
    person: string;
    phone: string | null;
    dob: string | null;
    sex: string | null;
    years: number | null;
    observed: string | null;
    address: string | null;
  };
};

export async function loadDetails(user: User) {
  const [saved, legacy, family, addresses, verified] = await Promise.all([
    db
      .from("patient_details")
      .select("full_name,mobile,birth_date,sex,age_years")
      .eq("owner_id", user.id)
      .maybeSingle(),
    db.from("profiles").select("full_name,phone").eq("id", user.id).maybeSingle(),
    db
      .from("family_members")
      .select("id,full_name,mobile,email,date_of_birth,sex,relation")
      .eq("account_user_id", user.id)
      .order("created_at"),
    db
      .from("patient_addresses")
      .select("id,label,house,building,locality,landmark,pincode")
      .eq("owner_id", user.id)
      .order("label"),
    db.rpc("nova_my_profile", { operation: "read" }),
  ]);
  const meta = user.user_metadata || {};
  const members = (family.data ?? []) as Family[];
  const people = members.filter((m) => m.relation === "self");
  const me = people.length === 1 ? people[0] : null;
  const d = saved.data;
  // Only the verified RPC may supply clinical defaults. Never guess from a
  // shared email, family member, last booking, or the order of reports.
  const response = verified.data as LinkedDefaults | null;
  const linkState = verified.error || !response ? ("error" as const) : response.state;
  const record = linkState === "linked" ? response?.details : undefined;
  const savedName = first(d?.full_name);
  // What they typed at sign-up fills the gaps until they save a profile. After that, a blank is their choice.
  const birth = d ? first(d.birth_date, record?.dob) : first(record?.dob, me?.date_of_birth, meta.date_of_birth, meta.dob);
  const years = d?.age_years ?? record?.years;
  return {
    name:
      savedName || record?.person || first(meta.full_name, legacy.data?.full_name, me?.full_name, meta.name),
    phone: normalizeIndianMobile(
      d || record
        ? first(d?.mobile, record?.phone)
        : first(meta.phone, meta.mobile_unverified, legacy.data?.phone, me?.mobile, user.phone, meta.mobile),
    ),
    dob: birth,
    sex: titleSex(d ? first(d.sex, record?.sex) : first(record?.sex, me?.sex, meta.sex, meta.gender)),
    linkState,
    recordedAge: !birth && years != null ? String(years) : "",
    recordedDay: d?.age_years != null ? "" : record?.observed || "",
    recordedAddress: record?.address || "",
    family: members.filter((m) => m !== me),
    addresses: (addresses.data ?? []) as (Address & { id: string })[],
    failed: !!(saved.error || family.error || addresses.error || (!d && legacy.error)),
  };
}
export type Details = Awaited<ReturnType<typeof loadDetails>>;

export function loginDestination() {
  const next = new URLSearchParams(location.search).get("next");
  let path = next;
  try {
    path ??= sessionStorage.getItem("nova.return");
  } catch {}
  return path &&
    /^\/(?:book|patient\/(?:profile|family|account|bookings|dashboard|addresses|trends)|packages|tests)\/$/.test(
      path,
    )
    ? path
    : "/patient/dashboard/";
}
