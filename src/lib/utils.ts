import { defaultWhatsappMessage, siteConfig } from "@/config/site";

export function cn(...classes: Array<string | number | bigint | boolean | null | undefined>) {
  return classes.filter((c): c is string => typeof c === "string" && c.length > 0).join(" ");
}

export function getWhatsappUrl(message = defaultWhatsappMessage) {
  return `https://wa.me/${siteConfig.whatsappNumber}?text=${encodeURIComponent(
    message,
  )}`;
}

export function getCallUrl() {
  return `tel:${siteConfig.phone}`;
}

export function getDirectionsUrl() {
  if (siteConfig.googleMapsUrl.startsWith("http")) {
    return siteConfig.googleMapsUrl;
  }

  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    siteConfig.address,
  )}`;
}

export function getDoctorCallUrl(phone: string) {
  return `tel:${phone}`;
}

export function slugToTitle(slug: string) {
  return slug
    .split("-")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

export function safeJsonLd(data: unknown) {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

export function normalizeIndianMobile(value: string) {
  const digits = value.replace(/\D/g, "");

  if (digits.length === 12 && digits.startsWith("91")) {
    return digits.slice(2);
  }

  if (digits.length === 11 && digits.startsWith("0")) {
    return digits.slice(1);
  }

  return digits;
}

export function isValidIndianMobile(value: string) {
  return /^[6-9]\d{9}$/.test(normalizeIndianMobile(value));
}

/** True when a price string holds a real amount (not "Contact for price"). */
export function hasPrice(price: string | null | undefined) {
  return Boolean(price && /\d/.test(price));
}

/** Patient-friendly fasting label from catalogue values like "No", "Yes", "As advised". */
export function fastingLabel(value: string) {
  const v = value.trim();
  if (/^no$/i.test(v)) return "No fasting";
  if (/^yes$/i.test(v)) return "Fasting required";
  if (/^as advised$/i.test(v)) return "Fasting as advised";
  return v;
}

/** "2026-01-10" as "10 Jan 2026", without timezone drift. */
export function formatPublishDate(value: string) {
  const d = new Date(`${value.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

/** Reading time at ~200 words a minute, at least 1 minute. */
export function readingMinutes(text: string) {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 200));
}
