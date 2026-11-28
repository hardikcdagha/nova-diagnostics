/**
 * Date formatting for staff and patient screens. The lab runs on India time,
 * so timestamps are always shown in IST whatever the computer's timezone.
 */

const IST = "Asia/Kolkata";

/** A full timestamp (e.g. created_at) as "28 Nov 2026, 10:30 am" in IST. */
export function formatDateTimeIST(iso: string | null | undefined) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-IN", {
    timeZone: IST,
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/**
 * A date-only value (YYYY-MM-DD, e.g. preferred_date). Formatted in UTC so the
 * calendar day never shifts, whatever the browser's timezone.
 */
export function formatDateOnly(
  value: string | null | undefined,
  opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" },
) {
  if (!value) return "—";
  const d = new Date(`${value.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString("en-IN", { ...opts, timeZone: "UTC" });
}

/** Calendar date in IST for a timestamp, as "28 Nov 2026". */
export function formatDateIST(iso: string | null | undefined) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-IN", { timeZone: IST, day: "numeric", month: "short", year: "numeric" });
}
