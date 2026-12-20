export const aliases: Record<string, string> = {
  cbc: "Complete blood count", "thyroid-profile": "TFT", tsh: "Thyroid stimulating hormone",
  hba1c: "Glycated haemoglobin", "fasting-blood-sugar": "FBS",
  "post-prandial-blood-sugar": "PPBS", "liver-function-test": "LFT", "kidney-function-test": "KFT",
};

export function matchesCatalogue(query: string, slug: string, ...terms: string[]) {
  const normalize = (v: string) => v.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const text = normalize([slug, aliases[slug], ...terms].join(" "));
  return normalize(query).split(/ +/).every(word => text.includes(word));
}
