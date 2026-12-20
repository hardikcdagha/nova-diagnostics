import { patientSupabase as db } from "@/lib/supabase/patientClient";
import type { User } from "@supabase/supabase-js";
import { normalizeIndianMobile } from "@/lib/utils";

export type Family = {
  id: string;
  full_name: string;
  date_of_birth: string | null;
  mobile: string | null;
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
  return String(Number(date.slice(0, 4)) - Number(birth.slice(0, 4)) - (date.slice(5) < birth.slice(5) ? 1 : 0));
}
export const titleSex = (v: string | null) => (v ? v.charAt(0).toUpperCase() + v.slice(1).toLowerCase() : "");
const first = (...values: unknown[]) => String(values.find((v) => typeof v === "string" && v.trim()) || "").trim();
export async function loadDetails(user: User) {
  const [saved, legacy, family, addresses] = await Promise.all([
    db.from("patient_details").select("full_name,mobile,birth_date,sex").eq("owner_id", user.id).maybeSingle(),
    db.from("profiles").select("full_name,phone").eq("id", user.id).maybeSingle(),
    db
      .from("family_members")
      .select("id,full_name,mobile,date_of_birth,sex,relation")
      .eq("account_user_id", user.id)
      .order("created_at"),
    db
      .from("patient_addresses")
      .select("id,label,house,building,locality,landmark,pincode")
      .eq("owner_id", user.id)
      .order("label"),
  ]);
  const meta = user.user_metadata || {};
  const members = (family.data ?? []) as Family[];
  const people = members.filter((m) => m.relation === "self");
  const me = people.length === 1 ? people[0] : null;
  const d = saved.data;
  // Never infer account ownership from name, a report, an email match or booking history.
  return {
    name: d ? (d.full_name as string) : first(meta.full_name, legacy.data?.full_name, me?.full_name, meta.name),
    phone: normalizeIndianMobile(
      d
        ? d.mobile || ""
        : first(meta.phone, meta.mobile_unverified, legacy.data?.phone, me?.mobile, user.phone, meta.mobile),
    ),
    dob: d ? first(d.birth_date) : first(me?.date_of_birth, meta.date_of_birth, meta.dob),
    sex: titleSex(d ? first(d.sex) : first(me?.sex, meta.sex, meta.gender)),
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
