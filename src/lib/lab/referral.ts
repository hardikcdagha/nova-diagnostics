/**
 * The referring doctor's cut on an order, worked out per test like the
 * lab's old EzyReports statement. Each test pays, in this order:
 *   1. the doctor's own % for that test (Referring doctors, "Different cut
 *      for these tests", e.g. Dr Girish 30% on CBC),
 *   2. the test's own Referral % (set on the test in Test catalogue, e.g.
 *      25% for Dengue NS1),
 *   3. the doctor's usual Referral %.
 * A discount on the bill reduces the cut in the same proportion. The
 * patient's price is never changed by any of this. Without the doctor's own
 * list (`own` left out or empty) this is exactly the earlier rule.
 */
export type FeeLine = { test_id: string; price_inr: number; status?: string };
/** One doctor's own cut per test: test id → %. */
export type DoctorTestPct = Map<string, number>;

/** The % a test pays for this doctor, or null when none applies. */
export function cutPctFor(testId: string, testPct: Map<string, number | null>, doctorPct: number | null, own?: DoctorTestPct) {
  return own?.get(testId) ?? testPct.get(testId) ?? doctorPct;
}

export function referralFee(lines: FeeLine[], testPct: Map<string, number | null>, doctorPct: number | null, subtotal: number, net: number, own?: DoctorTestPct) {
  let gross = 0;
  for (const l of lines) {
    if (l.status === "cancelled") continue;
    const pct = cutPctFor(l.test_id, testPct, doctorPct, own);
    if (pct != null) gross += (Number(l.price_inr) * Number(pct)) / 100;
  }
  const factor = subtotal > 0 ? Math.min(1, Math.max(0, net / subtotal)) : 1;
  return Math.round(gross * factor);
}

/** True when some test on the order has no % at all: not the doctor's own for it, not the test's, and the doctor has no usual % either. */
export function missingRate(lines: FeeLine[], testPct: Map<string, number | null>, doctorPct: number | null, own?: DoctorTestPct) {
  return doctorPct == null && lines.some((l) => l.status !== "cancelled" && cutPctFor(l.test_id, testPct, null, own) == null);
}
