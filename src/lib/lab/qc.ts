/**
 * Westgard multirule QC on a single control series (one material, one
 * parameter), newest value last. Pure functions so they can be tested alone.
 *
 * Reject: 1-3s, 2-2s, R-4s, 4-1s, 10x.  Warning: 1-2s.
 */

export type QcOutcome = "accepted" | "warning" | "rejected";
export type QcEval = { outcome: QcOutcome; rules: string[]; z: number };

export const RULE_TEXT: Record<string, string> = {
  "1-2s": "One value beyond 2 SD: check before running patients.",
  "1-3s": "One value beyond 3 SD: random error, reject the run.",
  "2-2s": "Two values in a row beyond 2 SD on the same side: systematic error.",
  "R-4s": "Two values in a row more than 4 SD apart: random error.",
  "4-1s": "Four values in a row beyond 1 SD on the same side: systematic shift.",
  "10x": "Ten values in a row on the same side of the mean: drift.",
};

export const zScore = (value: number, mean: number, sd: number) => (value - mean) / sd;

/** Evaluate the newest value against the earlier ones (oldest first). */
export function westgard(previousValues: number[], value: number, mean: number, sd: number): QcEval {
  const zs = [...previousValues, value].map((v) => zScore(v, mean, sd));
  const z = zs[zs.length - 1];
  const last = (n: number) => zs.slice(-n);
  const sameSide = (arr: number[], limit: number) => arr.length > 0 && (arr.every((x) => x > limit) || arr.every((x) => x < -limit));
  const rules: string[] = [];

  if (Math.abs(z) > 3) rules.push("1-3s");
  if (zs.length >= 2 && sameSide(last(2), 2)) rules.push("2-2s");
  if (zs.length >= 2) {
    const [a, b] = last(2);
    if ((a > 2 && b < -2) || (a < -2 && b > 2)) rules.push("R-4s");
  }
  if (zs.length >= 4 && sameSide(last(4), 1)) rules.push("4-1s");
  if (zs.length >= 10 && sameSide(last(10), 0)) rules.push("10x");

  if (rules.length) return { outcome: "rejected", rules, z };
  if (Math.abs(z) > 2) return { outcome: "warning", rules: ["1-2s"], z };
  return { outcome: "accepted", rules: [], z };
}
