/**
 * Starter report structures for formats EzyReport has and a plain parameter
 * list does not: histopathology (long-text sections) and culture with
 * antibiotic sensitivity (S/I/R picklists). Structure only: no ranges, no
 * prices, no medical wording. The lab edits everything afterwards.
 */
import type { Master } from "./api";
import { savePanel, saveParameter, saveTest } from "./api";
import type { ResultType } from "./types";

type P = { code: string; name: string; type: ResultType; options?: string[]; sub?: string };
type Template = { key: string; title: string; description: string; panel: { code: string; name: string; department: string; newPage: boolean }; test: { code: string; name: string; sample: string; container: string }; params: P[] };

const SIR = ["Sensitive", "Intermediate", "Resistant"];
const ANTIBIOTICS = [
  "Amikacin", "Amoxicillin-clavulanate", "Ampicillin", "Cefixime", "Ceftriaxone", "Cefuroxime", "Ciprofloxacin",
  "Cotrimoxazole", "Fosfomycin", "Gentamicin", "Imipenem", "Levofloxacin", "Meropenem", "Nitrofurantoin",
  "Norfloxacin", "Piperacillin-tazobactam",
];

export const TEMPLATES: Template[] = [
  {
    key: "histo",
    title: "Histopathology report",
    description: "Specimen, gross, microscopy, impression, comments and addendum as long-text sections, on its own page.",
    panel: { code: "HISTO", name: "Histopathology report", department: "Histopathology", newPage: true },
    test: { code: "HISTO", name: "Histopathology examination", sample: "Tissue", container: "Formalin container" },
    params: [
      { code: "HP_SPECIMEN", name: "Specimen", type: "memo" },
      { code: "HP_CLINICAL", name: "Clinical details", type: "memo" },
      { code: "HP_GROSS", name: "Gross examination", type: "memo" },
      { code: "HP_MICRO", name: "Microscopic examination", type: "memo" },
      { code: "HP_IMPRESSION", name: "Impression", type: "memo" },
      { code: "HP_COMMENT", name: "Comments", type: "memo" },
      { code: "HP_ADDENDUM", name: "Addendum", type: "memo" },
    ],
  },
  {
    key: "culture",
    title: "Culture and sensitivity",
    description: `Specimen, growth, organism and colony count, then ${ANTIBIOTICS.length} antibiotics with Sensitive / Intermediate / Resistant choices.`,
    panel: { code: "CULTURE", name: "Culture and sensitivity", department: "Microbiology", newPage: false },
    test: { code: "CULTURE", name: "Culture and sensitivity", sample: "Urine / pus / swab", container: "Sterile container" },
    params: [
      { code: "CS_SPECIMEN", name: "Specimen", type: "text" },
      { code: "CS_GROWTH", name: "Culture", type: "option", options: ["No growth after 48 hours of incubation", "Growth seen", "Mixed growth, likely contamination"] },
      { code: "CS_ORGANISM", name: "Organism isolated", type: "text" },
      { code: "CS_COUNT", name: "Colony count", type: "text" },
      ...ANTIBIOTICS.map((a, i) => ({
        code: `AB_${a.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 20)}`,
        name: a,
        type: "option" as ResultType,
        options: SIR,
        sub: i === 0 ? "Antibiotic sensitivity" : undefined,
      })),
      { code: "CS_REMARK", name: "Remarks", type: "memo" },
    ],
  },
];

/** Creates the template's parameters, panel and a billable test (price 0, to be set). */
export async function applyTemplate(t: Template, master: Master) {
  const taken = new Set([...master.parameters.map((p) => p.code), ...master.panels.map((p) => p.code), ...master.tests.map((x) => x.code)]);
  const clash = [t.panel.code, t.test.code, ...t.params.map((p) => p.code)].filter((c, i, all) => taken.has(c) && all.indexOf(c) === i);
  if (clash.length) throw new Error(`Already in the test master: ${clash.slice(0, 5).join(", ")}${clash.length > 5 ? "…" : ""}. Rename or remove those first.`);

  const items: Array<{ parameter_id: string; subheading: string | null }> = [];
  for (const [i, p] of t.params.entries()) {
    const id = await saveParameter(
      { code: p.code, name: p.name, department: t.panel.department, result_type: p.type, options: p.options ?? [], decimals: 0, sort_order: 100 + i, is_active: true },
      [],
    );
    items.push({ parameter_id: id, subheading: p.sub ?? null });
  }
  const panelId = await savePanel({ code: t.panel.code, name: t.panel.name, department: t.panel.department, new_page: t.panel.newPage, is_active: true }, items);
  await saveTest({ code: t.test.code, name: t.test.name, price_inr: 0, sample_type: t.test.sample, container: t.test.container, category: t.panel.department, is_active: true }, [{ panel_id: panelId, parameter_id: null }], []);
}
