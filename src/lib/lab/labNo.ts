/**
 * Lab numbers and finding orders by them.
 *
 * A lab number is a prefix and a running number, NV-00042 (Nova) or SH-00042
 * (a referrer with their own prefix). Orders made before that have the date and
 * that day's count, 261211-001. Staff can type any of these, or just the digits:
 * 42, 00042, nv42 and "NV 42" all find NV-00042; 42 also finds SH-00042.
 */
import { staffSupabase as db } from "@/lib/supabase/staffClient";

const FULL = /^(?:[A-Z]{2,5}-\d{5,}|\d{6}-\d{3,})$/i;
/** The lab number in a Nova Lab report's path (<report no>/<lab no>.pdf). */
const IN_PATH = /\/((?:[A-Z]{2,5}-\d{5,}|\d{6}-\d{3,}))\.pdf$/;

/** A complete lab number, as printed and scanned. */
export const isFullLabNo = (s: string) => FULL.test(s.trim());

/** The lab number of a report made in Nova Lab, or null for an uploaded report. */
export const labNoInPath = (path: string | null | undefined) => path?.match(IN_PATH)?.[1] ?? null;

type Wanted = { kind: "number"; prefix: string | null; digits: string } | { kind: "dated"; start: string };

/** What lab number the typed text could mean, or null when it isn't one. */
function wanted(raw: string): Wanted[] {
  const s = raw.trim();
  const out: Wanted[] = [];
  const m = s.match(/^(?:([A-Za-z]{2,5})[\s-]*)?(\d{1,7})$/);
  const n = m ? Number(m[2]) : 0;
  if (m && n > 0) out.push({ kind: "number", prefix: m[1]?.toUpperCase() ?? null, digits: String(n).padStart(5, "0") });
  // An older number (or its date), typed in full or from the start.
  if (/^\d{6}(?:-\d*)?$/.test(s)) out.push({ kind: "dated", start: s });
  return out;
}

/** Whether the text can be a lab number, so it's worth looking one up. */
export const mayBeLabNo = (s: string) => wanted(s).length > 0;

/** Whether a lab number is the one typed (digits alone match any prefix). */
export function matchesLabNo(labNo: string | null | undefined, typed: string): boolean {
  if (!labNo) return false;
  return wanted(typed).some((w) => (w.kind === "dated" ? labNo.startsWith(w.start) : w.prefix ? labNo === `${w.prefix}-${w.digits}` : /^[A-Z]/.test(labNo) && labNo.endsWith(`-${w.digits}`)));
}

/** Database conditions that find the typed lab number, for .or(). Empty when it isn't one. */
export const labNoFilters = (typed: string): string[] =>
  wanted(typed).map((w) => (w.kind === "dated" ? `lab_no.like.${w.start}%` : w.prefix ? `lab_no.eq.${w.prefix}-${w.digits}` : `lab_no.like.%-${w.digits}`));

/** Orders with the typed lab number, newest first. */
export async function findByLabNo<T>(typed: string, columns: string, limit = 20): Promise<T[]> {
  const f = labNoFilters(typed);
  if (!f.length) return [];
  const { data, error } = await db.from("lab_visits").select(columns).or(f.join(",")).order("created_at", { ascending: false }).limit(limit);
  if (error) console.error("[lab] find lab number", error.message);
  return (data ?? []) as unknown as T[];
}
