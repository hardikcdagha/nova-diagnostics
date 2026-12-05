/**
 * Shared rules for the staff workspace: queue statuses, what counts as "open",
 * waiting time, note history and how patient names are displayed.
 */
import type { Tone } from "@/components/ds";
import { siteConfig } from "@/config/site";

export type QueueKind = "home" | "prescription" | "enquiry";

type QueueConfig = {
  table: "home_collection_requests" | "prescription_requests" | "contact_enquiries";
  title: string;
  singular: string;
  path: string;
  statuses: readonly string[];
  /** Statuses that close a request. Everything else is still open work. */
  done: readonly string[];
  /** Statuses that ask for confirmation before being applied. */
  confirm: readonly string[];
};

export const QUEUES: Record<QueueKind, QueueConfig> = {
  home: {
    table: "home_collection_requests",
    title: "Home collections",
    singular: "home collection",
    path: "/admin/home-collections",
    statuses: ["New", "Viewed", "Called", "Confirmed", "Sample Collected", "Completed", "Cancelled", "No Response"],
    done: ["Completed", "Cancelled", "No Response"],
    confirm: ["Cancelled", "No Response"],
  },
  prescription: {
    table: "prescription_requests",
    title: "Prescription requests",
    singular: "prescription request",
    path: "/admin/prescription-requests",
    statuses: ["New", "Viewed", "Contacted", "Booked", "Completed", "Cancelled"],
    done: ["Completed", "Cancelled"],
    confirm: ["Cancelled"],
  },
  enquiry: {
    table: "contact_enquiries",
    title: "Enquiries",
    singular: "enquiry",
    path: "/admin/enquiries",
    statuses: ["New", "Viewed", "Contacted", "Resolved", "Closed", "Spam"],
    done: ["Resolved", "Closed", "Spam"],
    confirm: ["Spam"],
  },
};

export function isOpen(kind: QueueKind, status: string) {
  return !QUEUES[kind].done.includes(status);
}

/** PostgREST filter value listing the closed statuses, for `.not("status", "in", ...)`. */
export function doneFilter(kind: QueueKind) {
  return `(${QUEUES[kind].done.map((s) => `"${s}"`).join(",")})`;
}

export function statusTone(status: string): Tone {
  switch (status) {
    case "New":
      return "accent";
    case "Viewed":
      return "warning";
    case "Called":
    case "Contacted":
    case "Confirmed":
    case "Booked":
    case "Sample Collected":
      return "info";
    case "Completed":
    case "Resolved":
    case "ready":
      return "success";
    case "Spam":
    case "revoked":
      return "danger";
    case "draft":
      return "warning";
    default:
      return "neutral";
  }
}

export function reportStatusLabel(status: string) {
  return status === "ready" ? "Ready" : status === "revoked" ? "Revoked" : status === "draft" ? "Draft" : status === "archived" ? "Archived" : status;
}

/* ---------- Time ---------- */

const HOUR = 3_600_000;

/** "Just now", "3 h", "2 days" since a timestamp. */
export function waitingFor(iso: string, now = Date.now()) {
  const ms = Math.max(0, now - new Date(iso).getTime());
  if (ms < HOUR) return ms < 5 * 60_000 ? "Just now" : `${Math.round(ms / 60_000)} min`;
  if (ms < 24 * HOUR) return `${Math.floor(ms / HOUR)} h`;
  const days = Math.floor(ms / (24 * HOUR));
  return `${days} day${days === 1 ? "" : "s"}`;
}

/** Open and waiting more than 24 hours. */
export function isOverdue(iso: string, now = Date.now()) {
  return now - new Date(iso).getTime() > 24 * HOUR;
}

/** Today's date in India as YYYY-MM-DD. */
export function todayIST() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

/** Midnight today in India, as an ISO timestamp (for "created today" queries). */
export function startOfTodayISTIso() {
  return new Date(`${todayIST()}T00:00:00+05:30`).toISOString();
}

/* ---------- Names and phone numbers ---------- */

export { displayName } from "@/lib/names";

export function last10(mobile: string | null | undefined) {
  return (mobile ?? "").replace(/\D/g, "").slice(-10);
}

/**
 * Lab and leadership numbers that must never be used as another patient's
 * mobile, with the person each belongs to (null for the lab's own line).
 */
const STAFF_OWNERS = new Map<string, string | null>([
  [last10(siteConfig.phone), null],
  ...siteConfig.doctors.map((d) => [last10(d.phone), d.name] as [string, string]),
]);

export const STAFF_NUMBERS = new Set(STAFF_OWNERS.keys());

const TITLES = new Set(["mr", "mrs", "ms", "miss", "dr", "master", "baby", "shri", "sri", "smt", "kumari", "km", "prof"]);

/** A name's words, lower-cased, without titles, punctuation or single-letter initials. */
function nameWords(name: string) {
  return name
    .toLowerCase()
    .replace(/^\s*report\s+of\s+/, "")
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1 && !TITLES.has(w));
}

/** True when every word of the staff member's name is in the patient's name. */
function isSamePerson(ownerName: string, patientName: string) {
  const owner = nameWords(ownerName);
  const patient = new Set(nameWords(patientName));
  return owner.length > 0 && owner.every((w) => patient.has(w));
}

/** Who a lab or leadership number belongs to: their name, "the lab", or null if it isn't one. */
export function staffNumberOwner(mobile: string | null | undefined) {
  const n = last10(mobile);
  if (n.length !== 10 || !STAFF_OWNERS.has(n)) return null;
  return STAFF_OWNERS.get(n) ?? "the lab";
}

/**
 * A lab or leadership number used as someone else's mobile. Pass the patient's
 * name: a staff member's own report on their own number (Chandresh Dagha on
 * his number) is a real patient number, not a staff one.
 */
export function isStaffNumber(mobile: string | null | undefined, patientName?: string | null) {
  const n = last10(mobile);
  if (n.length !== 10 || !STAFF_OWNERS.has(n)) return false;
  const owner = STAFF_OWNERS.get(n);
  return !(owner && patientName && isSamePerson(owner, patientName));
}

export function whatsappLink(mobile: string, text?: string) {
  const n = last10(mobile);
  if (n.length !== 10) return null;
  return `https://wa.me/91${n}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
}

/* ---------- Notes history ---------- */

export type NoteEntry = { at: string | null; by: string | null; text: string };

const HEADER = /^\[(.+?) · (.+?)\]$/;

/**
 * Staff notes are stored in the existing text column as an append-only log:
 *   [28 Nov 2026, 10:30 am · hardikd]
 *   Called, will come tomorrow
 * Older free-text notes (no header) are shown as one "Earlier note".
 */
export function parseNotes(raw: string | null | undefined): NoteEntry[] {
  if (!raw?.trim()) return [];
  const blocks = raw.split(/\n{2,}(?=\[)/);
  const entries: NoteEntry[] = [];
  for (const block of blocks) {
    const [first, ...rest] = block.split("\n");
    const m = first.match(HEADER);
    if (m) entries.push({ at: m[1], by: m[2], text: rest.join("\n").trim() });
    else entries.push({ at: null, by: null, text: block.trim() });
  }
  return entries.filter((e) => e.text).reverse();
}

export function appendNote(raw: string | null | undefined, text: string, email: string | null | undefined) {
  const at = new Date().toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  const by = (email ?? "staff").split("@")[0];
  const entry = `[${at} · ${by}]\n${text.trim()}`;
  return raw?.trim() ? `${raw.trim()}\n\n${entry}` : entry;
}

/**
 * Report columns safe to load in bulk. Excludes the share token and its hash;
 * the token for a single report is fetched only when its detail panel is open.
 */
export const REPORT_LIST_COLUMNS =
  "id, report_number, patient_id, patient_name, patient_mobile, patient_email, test_name, report_date, file_path, status, expires_at, revoked_at, download_count, max_downloads, uploaded_by, created_at, updated_at";
