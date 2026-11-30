/**
 * The referring doctor's cut on an order, worked out per test like the
 * lab's old EzyReports statement: each test pays its own Referral % (set on
 * the test in Test catalogue, e.g. 25% for Dengue NS1) or, when the test has
 * none, the doctor's Referral %. A discount on the bill reduces the cut in
 * the same proportion.
 */
export type FeeLine = { test_id: string; price_inr: number; status?: string };

export function referralFee(lines: FeeLine[], testPct: Map<string, number | null>, doctorPct: number | null, subtotal: number, net: number) {
  let gross = 0;
  for (const l of lines) {
    if (l.status === "cancelled") continue;
    const pct = testPct.get(l.test_id) ?? doctorPct;
    if (pct != null) gross += (Number(l.price_inr) * Number(pct)) / 100;
  }
  const factor = subtotal > 0 ? Math.min(1, Math.max(0, net / subtotal)) : 1;
  return Math.round(gross * factor);
}

/** True when some test on the order has no % of its own and the doctor has none either. */
export function missingRate(lines: FeeLine[], testPct: Map<string, number | null>, doctorPct: number | null) {
  return doctorPct == null && lines.some((l) => l.status !== "cancelled" && testPct.get(l.test_id) == null);
}
