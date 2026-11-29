/**
 * Display a patient name consistently ("MR. PRASHANT SHAH" → "Mr. Prashant Shah",
 * "Report Of Mrs. X" → "Mrs. X"). The stored value is never changed.
 */
export function displayName(raw: string | null | undefined) {
  if (!raw) return "—";
  const cleaned = raw.replace(/^\s*report\s+of\s+/i, "").replace(/\s+/g, " ").trim();
  return cleaned
    .toLowerCase()
    .replace(/(^|[\s.'(-])([a-z])/g, (_m, sep: string, ch: string) => sep + ch.toUpperCase());
}
