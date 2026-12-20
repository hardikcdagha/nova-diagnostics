/**
 * Date formatting for staff and patient screens. The lab runs on India time,
 * so timestamps are always shown in IST whatever the computer's timezone.
 */

const IST = "Asia/Kolkata";
const indiaCalendar = new Intl.DateTimeFormat("en-CA", {
  timeZone: IST, year: "numeric", month: "2-digit", day: "2-digit",
});

/** India calendar key for an instant, independent of the workstation zone. */
export function istDay(instant: string | Date = new Date()) {
  if (typeof instant === "string" && /^\d{4}-\d{2}-\d{2}$/.test(instant)) return instant;
  return indiaCalendar.format(new Date(instant));
}

/** The input is already an India calendar day. Shift whole dates without converting local midnight to UTC. */
export function shiftDay(day: string, offset: number) {
  const date = new Date(day + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

export function formatDayRange(from: string, to: string) {
  if (!from || !to) return "the selected dates";
  if (from === to) return formatDateOnly(from);
  const start = from.slice(0, 7) === to.slice(0, 7) ? String(Number(from.slice(-2)))
    : from.slice(0, 4) === to.slice(0, 4) ? formatDateOnly(from, { day: "numeric", month: "short" })
    : formatDateOnly(from);
  return start + "–" + formatDateOnly(to);
}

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

export function lastDayOfMonth(month: string) {
  const [year, m] = month.split("-").map(Number);
  return new Date(Date.UTC(year, m, 0)).toISOString().slice(0, 10);
}

/** Both dates are inclusive in the UI. The database upper bound is exclusive. */
export function indiaWindow(from: string, to: string) {
  return {
    start: new Date(from + "T00:00:00+05:30").toISOString(),
    end: new Date(shiftDay(to, 1) + "T00:00:00+05:30").toISOString(),
  };
}
