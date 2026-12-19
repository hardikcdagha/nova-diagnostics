import type { LabTest } from "./types";

/** Short names staff type for a test, from the lab's old reports (e.g. RFT for the kidney function test). */
const TEST_ALIASES: Record<string, string[]> = {
  rft: ["KFT"],
  kft: ["KFT"],
  rma: ["MALAG"],
  mat: ["MALAG"],
  sugar: ["FBS", "PPBS", "RBS"],
  "bl sugar": ["FBS", "PPBS", "RBS"],
  "bl. sugar": ["FBS", "PPBS", "RBS"],
  bun: ["UREABUN"],
  urea: ["UREABUN", "UREA"],
  t3t4tsh: ["THYROID"],
  typhi: ["TYPHIDOT", "WIDAL"],
  "s.typhi": ["TYPHIDOT"],
  igm: ["DENAB", "TYPHIDOT"],
  dengue: ["NS1", "DENAB", "DENPROF"],
  group: ["BLOODGRP"],
  bilirubin: ["BILI"],
  billirubin: ["BILI"],
  ptinr: ["PTINR"],
  "pt-inr": ["PTINR"],
  "bt ct": ["BTCT"],
  btct: ["BTCT"],
  ua: ["URIC", "URINE"],
  stool: ["STOOL"],
};

/** Whether a test fits what staff typed: the start of its code, part of its name, or a short name they use. */
export function testMatches(t: Pick<LabTest, "code" | "name">, typed: string) {
  const s = typed.trim().toLowerCase();
  return t.code.toLowerCase().startsWith(s) || t.name.toLowerCase().includes(s) || (TEST_ALIASES[s] ?? []).includes(t.code);
}
