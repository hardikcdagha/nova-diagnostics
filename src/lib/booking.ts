export type VisitMode = "home" | "lab";

/** First minute of a collection window, in India time. */
export function windowStart(label: string) {
  const time = label.match(/^(\d{1,2}):(\d{2})(?: (am|pm))? to .* (am|pm)$/i);
  if (!time) return NaN;
  return (Number(time[1]) % 12 + ((time[3] || time[4]).toLowerCase() === "pm" ? 12 : 0)) * 60 + Number(time[2]);
}

// Match nova_checkout.allowed, including the minimum preparation time.
export function bookingClosesAt(day: string, label: string, cutoff: number) {
  return Date.parse(day + "T00:00:00+05:30") + (windowStart(label) - Math.max(cutoff, 90)) * 60000;
}
export type Rate = {
  code: string;
  name: string;
  price_inr: number;
  category: string | null;
  sample_type: string | null;
};
export type QuoteLine = Pick<Rate, "code" | "name" | "price_inr">;
export type BookingQuote = {
  tests: QuoteLine[];
  subtotal: number;
  discount: number;
  total: number | null;
  collection_fee: number;
};

// The staff master currently has no catalogue_slug values. Match only definite
// equivalents. A marketing package with a similar name is not a priced profile.
export const detailByCode: Record<string, string> = {
  CBC: "cbc", THYROID: "thyroid-profile", TSH: "tsh", HBA1C: "hba1c",
  FBS: "fasting-blood-sugar", PPBS: "post-prandial-blood-sugar", LIPID: "lipid-profile",
  LFT: "liver-function-test", KFT: "kidney-function-test", VITD: "vitamin-d",
  B12: "vitamin-b12", URINE: "urine-routine", NS1: "dengue-ns1",
  MP: "malaria-parasite-test", CRP: "crp", ESR: "esr", BLOODGRP: "blood-group",
  IRON: "iron-profile", ELEC: "electrolytes",
};
export const slugFor = (code: string) => detailByCode[code] ?? "lab-" + code.toLowerCase();
export const offer = "5% off individual tests from ₹500 at the lab, up to ₹100 per online booking.";
const format = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 0, maximumFractionDigits: 2 });
const paiseFormat = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2 });
export const inr = (value: number) => (Number.isInteger(value) ? format : paiseFormat).format(value);

// Keep calculations in paise. The insert trigger recomputes this independently.
export function labSavings(subtotal: number) {
  const paise = Math.round(subtotal * 100);
  return paise < 50000 ? 0 : Math.min(10000, Math.round(paise * 5 / 100)) / 100;
}

export function estimate(lines: (QuoteLine | undefined)[], mode: VisitMode): BookingQuote {
  const tests = lines.filter((t): t is QuoteLine => !!t);
  const subtotal = tests.reduce((sum, t) => sum + Math.round(t.price_inr * 100), 0) / 100;
  // Package prices already include their discount. Only individual tests earn lab savings.
  const eligible = tests.reduce((sum, t) => t.code.startsWith("PKG_") ? sum : sum + Math.round(t.price_inr * 100), 0);
  const discount = mode === "lab" ? labSavings(eligible / 100) : 0;
  const total = tests.length && lines.length === tests.length ? Math.round((subtotal - discount) * 100) / 100 : null;
  return { tests, subtotal, discount, total, collection_fee: 0 };
}
