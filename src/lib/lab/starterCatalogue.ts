/**
 * Starter test catalogue: the common routine pathology tests with units,
 * typical reference ranges (adult, with children's ranges where the adult
 * range is by sex) and calculated values, so Nova Lab can be
 * used on day one. These are commonly published adult intervals; the lab's
 * pathologist should review them and change any to match the lab's own
 * methods and analysers. Prices start at 0 for the lab to set.
 */
import type { Master } from "./api";
import { savePanel, saveParameter, saveTest } from "./api";
import type { LabRange, ResultType } from "./types";

type R = Omit<LabRange, "id" | "parameter_id">;
type Spec = {
  code: string;
  name: string;
  unit?: string;
  dec?: number;
  type?: ResultType;
  formula?: string;
  options?: string[];
  ranges?: R[];
  dept: string;
  sub?: string;
};

const ADULT = 18 * 365;
const MAX = 54750;
const any = (low: number | null, high: number | null, extra: Partial<R> = {}): R => ({
  sex: "any", age_min_days: 0, age_max_days: MAX, low, high, critical_low: null, critical_high: null, display_text: null, normal_values: [], ...extra,
});
const sexed = (m: [number, number], f: [number, number], extra: Partial<R> = {}): R[] => [
  { ...any(m[0], m[1], extra), sex: "male", age_min_days: ADULT },
  { ...any(f[0], f[1], extra), sex: "female", age_min_days: ADULT },
];
/** Children's range (birth to 18 years), used where the adult range is by sex. */
const kid = (low: number | null, high: number | null, extra: Partial<R> = {}): R => any(low, high, { age_max_days: ADULT, ...extra });
const text = (display_text: string, low: number | null = null, high: number | null = null): R => any(low, high, { display_text });
const normal = (...values: string[]): R => any(null, null, { normal_values: values });

const H = "Haematology";
const B = "Biochemistry";
const C = "Clinical pathology";
const S = "Serology";
const IM = "Immunology";

export const STARTER_PARAMETERS: Spec[] = [
  // Complete blood count
  { code: "HB", name: "Haemoglobin", unit: "g/dL", dec: 1, dept: H, ranges: [...sexed([13, 17], [12, 15], { critical_low: 7, critical_high: 20 }), any(11, 16)] },
  { code: "RBC", name: "Total RBC count", unit: "mill/cumm", dec: 2, dept: H, ranges: [...sexed([4.5, 5.5], [3.8, 4.8]), kid(4, 5.2)] },
  { code: "PCV", name: "Haematocrit (PCV)", unit: "%", dec: 1, dept: H, ranges: [...sexed([40, 50], [36, 46]), kid(35, 45)] },
  // Red cell indices fill themselves from Hb, RBC and PCV; staff can type the analyser's value over them.
  { code: "MCV", name: "MCV", unit: "fL", dec: 1, dept: H, sub: "Red cell indices", formula: "{PCV} / {RBC} * 10", ranges: [any(83, 101)] },
  { code: "MCH", name: "MCH", unit: "pg", dec: 1, dept: H, formula: "{HB} / {RBC} * 10", ranges: [any(27, 32)] },
  { code: "MCHC", name: "MCHC", unit: "g/dL", dec: 1, dept: H, formula: "{HB} / {PCV} * 100", ranges: [any(31.5, 34.5)] },
  { code: "RDW", name: "RDW-CV", unit: "%", dec: 1, dept: H, ranges: [any(11.6, 14)] },
  { code: "TLC", name: "Total leucocyte count", unit: "/cumm", dec: 0, dept: H, ranges: [{ ...any(4000, 10000, { critical_low: 2000, critical_high: 30000 }), age_min_days: ADULT }, kid(4500, 13500, { critical_low: 2000, critical_high: 30000 })] },
  { code: "NEUT", name: "Neutrophils", unit: "%", dec: 0, dept: H, sub: "Differential count", ranges: [any(40, 80)] },
  { code: "LYMPH", name: "Lymphocytes", unit: "%", dec: 0, dept: H, ranges: [any(20, 40)] },
  { code: "MONO", name: "Monocytes", unit: "%", dec: 0, dept: H, ranges: [any(2, 10)] },
  { code: "EOS", name: "Eosinophils", unit: "%", dec: 0, dept: H, ranges: [any(1, 6)] },
  { code: "BASO", name: "Basophils", unit: "%", dec: 0, dept: H, ranges: [any(0, 2)] },
  { code: "ANC", name: "Absolute neutrophil count", unit: "/cumm", dec: 0, dept: H, sub: "Absolute counts", type: "calculated", formula: "{TLC} * {NEUT} / 100", ranges: [any(2000, 7000, { critical_low: 500 })] },
  { code: "ALC", name: "Absolute lymphocyte count", unit: "/cumm", dec: 0, dept: H, type: "calculated", formula: "{TLC} * {LYMPH} / 100", ranges: [any(1000, 3000)] },
  { code: "AMC", name: "Absolute monocyte count", unit: "/cumm", dec: 0, dept: H, type: "calculated", formula: "{TLC} * {MONO} / 100", ranges: [any(200, 1000)] },
  { code: "AEC", name: "Absolute eosinophil count", unit: "/cumm", dec: 0, dept: H, type: "calculated", formula: "{TLC} * {EOS} / 100", ranges: [any(20, 500)] },
  { code: "ABC", name: "Absolute basophil count", unit: "/cumm", dec: 0, dept: H, type: "calculated", formula: "{TLC} * {BASO} / 100", ranges: [any(0, 100)] },
  { code: "PLT", name: "Platelet count", unit: "/cumm", dec: 0, dept: H, sub: "Platelets", ranges: [any(150000, 410000, { critical_low: 50000, critical_high: 1000000 })] },
  { code: "MPV", name: "Mean platelet volume (MPV)", unit: "fL", dec: 1, dept: H, ranges: [any(6.5, 12)] },
  { code: "ESR", name: "ESR (Westergren)", unit: "mm/hr", dec: 0, dept: H, ranges: [...sexed([0, 15], [0, 20]), kid(0, 10)] },

  // Diabetes
  { code: "FBS", name: "Glucose, fasting", unit: "mg/dL", dec: 0, dept: B, ranges: [any(70, 100, { critical_low: 50, critical_high: 400 })] },
  { code: "PPBS", name: "Glucose, post prandial (2 hrs)", unit: "mg/dL", dec: 0, dept: B, ranges: [any(70, 140, { critical_low: 50, critical_high: 400 })] },
  { code: "RBS", name: "Glucose, random", unit: "mg/dL", dec: 0, dept: B, ranges: [any(70, 140, { critical_low: 50, critical_high: 400 })] },
  { code: "HBA1C", name: "HbA1c (glycated haemoglobin)", unit: "%", dec: 1, dept: B, ranges: [text("Normal below 5.7; prediabetes 5.7 to 6.4; diabetes 6.5 and above", null, 5.6)] },
  { code: "EAG", name: "Estimated average glucose", unit: "mg/dL", dec: 0, dept: B, type: "calculated", formula: "28.7 * {HBA1C} - 46.7", ranges: [text("Below 117 matches an HbA1c below 5.7", null, 116)] },

  // Lipid profile
  { code: "TCHOL", name: "Total cholesterol", unit: "mg/dL", dec: 0, dept: B, ranges: [text("Desirable below 200; borderline 200 to 239; high 240 and above", null, 199)] },
  { code: "TG", name: "Triglycerides", unit: "mg/dL", dec: 0, dept: B, ranges: [text("Normal below 150; borderline 150 to 199; high 200 and above", null, 149)] },
  { code: "HDL", name: "HDL cholesterol", unit: "mg/dL", dec: 0, dept: B, ranges: [...sexed([40, 1000], [50, 1000], { display_text: "Low risk: 40 and above (men), 50 and above (women)" }), kid(45, 1000, { display_text: "Desirable 45 and above" })] },
  // Friedewald LDL and VLDL are left blank when triglycerides are 400 or more: measure LDL directly then.
  { code: "LDL", name: "LDL cholesterol (calculated)", unit: "mg/dL", dec: 0, dept: B, type: "calculated", formula: "if({TG} < 400, {TCHOL} - {HDL} - {TG} / 5)", ranges: [text("Optimal below 100; near optimal 100 to 129; borderline 130 to 159; high 160 and above", null, 129)] },
  { code: "VLDL", name: "VLDL cholesterol (calculated)", unit: "mg/dL", dec: 0, dept: B, type: "calculated", formula: "if({TG} < 400, {TG} / 5)", ranges: [any(null, 30)] },
  { code: "NONHDL", name: "Non-HDL cholesterol", unit: "mg/dL", dec: 0, dept: B, type: "calculated", formula: "{TCHOL} - {HDL}", ranges: [text("Desirable below 130; above desirable 130 to 159; borderline high 160 to 189; high 190 to 219; very high 220 and above", null, 129)] },
  { code: "CHOLHDL", name: "Total cholesterol / HDL ratio", unit: "", dec: 1, dept: B, type: "calculated", formula: "{TCHOL} / {HDL}", ranges: [text("3.5 to 5.0", null, 5)] },
  { code: "LDLHDL", name: "LDL / HDL ratio", unit: "", dec: 1, dept: B, type: "calculated", formula: "{LDL} / {HDL}", ranges: [text("Desirable 2.5 to 3.0; high risk above 3.5", null, 3.5)] },

  // Liver function
  { code: "TBIL", name: "Bilirubin, total", unit: "mg/dL", dec: 2, dept: B, ranges: [any(0.3, 1.2)] },
  { code: "DBIL", name: "Bilirubin, direct", unit: "mg/dL", dec: 2, dept: B, ranges: [any(0, 0.3)] },
  { code: "IBIL", name: "Bilirubin, indirect", unit: "mg/dL", dec: 2, dept: B, type: "calculated", formula: "{TBIL} - {DBIL}", ranges: [any(0.1, 1)] },
  { code: "SGOT", name: "SGOT (AST)", unit: "U/L", dec: 0, dept: B, ranges: [any(0, 40)] },
  { code: "SGPT", name: "SGPT (ALT)", unit: "U/L", dec: 0, dept: B, ranges: [any(0, 41)] },
  { code: "ASTALT", name: "SGOT / SGPT ratio", unit: "", dec: 2, dept: B, type: "calculated", formula: "{SGOT} / {SGPT}", ranges: [text("Usually below 1")] },
  { code: "ALP", name: "Alkaline phosphatase", unit: "U/L", dec: 0, dept: B, ranges: [{ ...any(40, 130), age_min_days: ADULT }, kid(100, 400, { display_text: "100 - 400 (higher while growing)" })] },
  { code: "GGT", name: "Gamma GT", unit: "U/L", dec: 0, dept: B, ranges: [...sexed([0, 60], [0, 40]), kid(0, 45)] },
  { code: "TPROT", name: "Total protein", unit: "g/dL", dec: 1, dept: B, ranges: [any(6.4, 8.3)] },
  { code: "ALB", name: "Albumin", unit: "g/dL", dec: 1, dept: B, ranges: [any(3.5, 5.2)] },
  { code: "GLOB", name: "Globulin", unit: "g/dL", dec: 1, dept: B, type: "calculated", formula: "{TPROT} - {ALB}", ranges: [any(2, 3.5)] },
  { code: "AGRATIO", name: "A/G ratio", unit: "", dec: 2, dept: B, type: "calculated", formula: "{ALB} / ({TPROT} - {ALB})", ranges: [any(1, 2.1)] },

  // Kidney function and electrolytes
  { code: "UREA", name: "Blood urea", unit: "mg/dL", dec: 0, dept: B, ranges: [any(17, 43)] },
  { code: "BUN", name: "Blood urea nitrogen", unit: "mg/dL", dec: 1, dept: B, type: "calculated", formula: "{UREA} / 2.14", ranges: [any(6, 20)] },
  { code: "CREAT", name: "Creatinine", unit: "mg/dL", dec: 2, dept: B, ranges: [...sexed([0.7, 1.3], [0.6, 1.1], { critical_high: 7 }), kid(0.3, 0.7, { critical_high: 7 })] },
  { code: "BUNCREAT", name: "BUN / creatinine ratio", unit: "", dec: 0, dept: B, type: "calculated", formula: "{BUN} / {CREAT}", ranges: [any(10, 20)] },
  // CKD-EPI 2021 (no race term), adults only; categories as KDIGO 2012.
  {
    code: "EGFR",
    name: "eGFR (CKD-EPI 2021)",
    unit: "mL/min/1.73m²",
    dec: 0,
    dept: B,
    type: "calculated",
    formula: "if({AGE} >= 18, 142 * min({CREAT} / (0.9 - 0.2 * {FEMALE}), 1) ^ (-0.302 + 0.061 * {FEMALE}) * max({CREAT} / (0.9 - 0.2 * {FEMALE}), 1) ^ -1.2 * 0.9938 ^ {AGE} * (1 + 0.012 * {FEMALE}))",
    ranges: [text("90 and above normal (G1); 60 to 89 mildly decreased (G2); 45 to 59 (G3a); 30 to 44 (G3b); 15 to 29 (G4); below 15 kidney failure (G5)", 60, null)],
  },
  { code: "URIC", name: "Uric acid", unit: "mg/dL", dec: 1, dept: B, ranges: [...sexed([3.5, 7.2], [2.6, 6]), kid(2, 5.5)] },
  { code: "CA", name: "Calcium", unit: "mg/dL", dec: 1, dept: B, ranges: [any(8.6, 10.2, { critical_low: 6.5, critical_high: 13 })] },
  { code: "NA", name: "Sodium", unit: "mmol/L", dec: 0, dept: B, ranges: [any(136, 145, { critical_low: 120, critical_high: 160 })] },
  { code: "K", name: "Potassium", unit: "mmol/L", dec: 1, dept: B, ranges: [any(3.5, 5.1, { critical_low: 2.5, critical_high: 6.5 })] },
  { code: "CL", name: "Chloride", unit: "mmol/L", dec: 0, dept: B, ranges: [any(98, 107)] },

  // Thyroid
  { code: "T3", name: "T3, total", unit: "ng/mL", dec: 2, dept: IM, ranges: [any(0.8, 2)] },
  { code: "T4", name: "T4, total", unit: "µg/dL", dec: 2, dept: IM, ranges: [any(5.1, 14.1)] },
  { code: "TSH", name: "TSH", unit: "µIU/mL", dec: 2, dept: IM, ranges: [any(0.27, 4.2)] },

  // Vitamins, iron, inflammation
  { code: "VITD", name: "Vitamin D (25-OH)", unit: "ng/mL", dec: 1, dept: IM, ranges: [text("Deficient below 20; insufficient 20 to 29; sufficient 30 to 100", 30, 100)] },
  { code: "B12", name: "Vitamin B12", unit: "pg/mL", dec: 0, dept: IM, ranges: [any(197, 771)] },
  { code: "IRON", name: "Serum iron", unit: "µg/dL", dec: 0, dept: B, ranges: [...sexed([65, 175], [50, 170]), kid(50, 120)] },
  { code: "TIBC", name: "TIBC", unit: "µg/dL", dec: 0, dept: B, ranges: [any(250, 450)] },
  { code: "UIBC", name: "UIBC", unit: "µg/dL", dec: 0, dept: B, type: "calculated", formula: "{TIBC} - {IRON}", ranges: [any(110, 370)] },
  { code: "TSAT", name: "Transferrin saturation", unit: "%", dec: 0, dept: B, type: "calculated", formula: "{IRON} / {TIBC} * 100", ranges: [any(20, 50)] },
  { code: "CRP", name: "C-reactive protein (CRP)", unit: "mg/L", dec: 1, dept: IM, ranges: [any(null, 5)] },

  // Serology
  { code: "NS1", name: "Dengue NS1 antigen", type: "option", options: ["Negative", "Positive"], dept: S, ranges: [normal("Negative")] },
  { code: "MP", name: "Malaria parasite (smear / card)", type: "option", options: ["Not detected", "P. vivax detected", "P. falciparum detected", "Mixed infection"], dept: S, ranges: [normal("Not detected")] },
  { code: "ABO", name: "Blood group (ABO)", type: "option", options: ["A", "B", "AB", "O"], dept: S },
  { code: "RH", name: "Rh factor", type: "option", options: ["Positive", "Negative"], dept: S },

  // Urine routine
  { code: "U_COLOUR", name: "Colour", type: "option", options: ["Pale yellow", "Yellow", "Dark yellow", "Amber", "Red", "Colourless"], dept: C, sub: "Physical examination", ranges: [normal("Pale yellow", "Yellow")] },
  { code: "U_APPEAR", name: "Appearance", type: "option", options: ["Clear", "Slightly turbid", "Turbid"], dept: C, ranges: [normal("Clear")] },
  { code: "U_PH", name: "Reaction (pH)", unit: "", dec: 1, dept: C, ranges: [any(4.6, 8)] },
  { code: "U_SG", name: "Specific gravity", unit: "", dec: 3, dept: C, ranges: [any(1.005, 1.03)] },
  { code: "U_PROT", name: "Protein", type: "option", options: ["Nil", "Trace", "+", "++", "+++", "++++"], dept: C, sub: "Chemical examination", ranges: [normal("Nil")] },
  { code: "U_GLU", name: "Glucose", type: "option", options: ["Nil", "Trace", "+", "++", "+++", "++++"], dept: C, ranges: [normal("Nil")] },
  { code: "U_KET", name: "Ketones", type: "option", options: ["Negative", "Positive"], dept: C, ranges: [normal("Negative")] },
  { code: "U_BIL", name: "Bilirubin", type: "option", options: ["Negative", "Positive"], dept: C, ranges: [normal("Negative")] },
  { code: "U_PUS", name: "Pus cells", unit: "/hpf", type: "text", dept: C, sub: "Microscopic examination", ranges: [text("0 to 5")] },
  { code: "U_EPI", name: "Epithelial cells", unit: "/hpf", type: "text", dept: C, ranges: [text("0 to 5")] },
  { code: "U_RBC", name: "Red blood cells", unit: "/hpf", type: "text", dept: C, ranges: [text("Nil")] },
  { code: "U_CAST", name: "Casts", type: "option", options: ["Absent", "Present"], dept: C, ranges: [normal("Absent")] },
  { code: "U_CRYS", name: "Crystals", type: "option", options: ["Absent", "Calcium oxalate", "Uric acid", "Amorphous phosphates"], dept: C, ranges: [normal("Absent")] },
];

type PanelSpec = { code: string; name: string; dept: string; params: string[]; test?: { name: string; sample: string; container: string } };

export const STARTER_PANELS: PanelSpec[] = [
  { code: "CBC", name: "Complete blood count", dept: H, params: ["HB", "RBC", "PCV", "MCV", "MCH", "MCHC", "RDW", "TLC", "NEUT", "LYMPH", "MONO", "EOS", "BASO", "ANC", "ALC", "AMC", "AEC", "ABC", "PLT", "MPV"], test: { name: "Complete blood count (CBC)", sample: "Whole blood", container: "EDTA (lavender)" } },
  { code: "LIPID", name: "Lipid profile", dept: B, params: ["TCHOL", "TG", "HDL", "LDL", "VLDL", "NONHDL", "CHOLHDL", "LDLHDL"], test: { name: "Lipid profile", sample: "Serum", container: "Plain (red) / SST" } },
  { code: "LFT", name: "Liver function test", dept: B, params: ["TBIL", "DBIL", "IBIL", "SGOT", "SGPT", "ASTALT", "ALP", "GGT", "TPROT", "ALB", "GLOB", "AGRATIO"], test: { name: "Liver function test (LFT)", sample: "Serum", container: "Plain (red) / SST" } },
  { code: "KFT", name: "Kidney function test", dept: B, params: ["UREA", "BUN", "CREAT", "BUNCREAT", "EGFR", "URIC", "CA", "NA", "K", "CL"], test: { name: "Kidney function test (KFT)", sample: "Serum", container: "Plain (red) / SST" } },
  { code: "ELEC", name: "Serum electrolytes", dept: B, params: ["NA", "K", "CL"], test: { name: "Serum electrolytes", sample: "Serum", container: "Plain (red) / SST" } },
  { code: "THYROID", name: "Thyroid profile (T3, T4, TSH)", dept: IM, params: ["T3", "T4", "TSH"], test: { name: "Thyroid profile (T3, T4, TSH)", sample: "Serum", container: "Plain (red) / SST" } },
  { code: "HBA1C_P", name: "Glycated haemoglobin", dept: B, params: ["HBA1C", "EAG"], test: { name: "HbA1c", sample: "Whole blood", container: "EDTA (lavender)" } },
  { code: "IRONP", name: "Iron studies", dept: B, params: ["IRON", "TIBC", "UIBC", "TSAT"], test: { name: "Iron studies", sample: "Serum", container: "Plain (red) / SST" } },
  { code: "BLOODGRP", name: "Blood group and Rh", dept: S, params: ["ABO", "RH"], test: { name: "Blood group and Rh", sample: "Whole blood", container: "EDTA (lavender)" } },
  { code: "URINE", name: "Urine routine examination", dept: C, params: ["U_COLOUR", "U_APPEAR", "U_PH", "U_SG", "U_PROT", "U_GLU", "U_KET", "U_BIL", "U_PUS", "U_EPI", "U_RBC", "U_CAST", "U_CRYS"], test: { name: "Urine routine and microscopy", sample: "Urine", container: "Sterile container" } },
];

// Single-parameter tests.
export const STARTER_SINGLE_TESTS: Array<{ code: string; param: string; name: string; sample: string; container: string }> = [
  { code: "FBS", param: "FBS", name: "Glucose, fasting (FBS)", sample: "Plasma", container: "Fluoride (grey)" },
  { code: "PPBS", param: "PPBS", name: "Glucose, post prandial (PPBS)", sample: "Plasma", container: "Fluoride (grey)" },
  { code: "RBS", param: "RBS", name: "Glucose, random (RBS)", sample: "Plasma", container: "Fluoride (grey)" },
  { code: "TSH", param: "TSH", name: "TSH", sample: "Serum", container: "Plain (red) / SST" },
  { code: "VITD", param: "VITD", name: "Vitamin D (25-OH)", sample: "Serum", container: "Plain (red) / SST" },
  { code: "B12", param: "B12", name: "Vitamin B12", sample: "Serum", container: "Plain (red) / SST" },
  { code: "CRP", param: "CRP", name: "CRP", sample: "Serum", container: "Plain (red) / SST" },
  { code: "ESR", param: "ESR", name: "ESR", sample: "Whole blood", container: "Citrate (black)" },
  { code: "CREAT", param: "CREAT", name: "Serum creatinine", sample: "Serum", container: "Plain (red) / SST" },
  { code: "URIC", param: "URIC", name: "Uric acid", sample: "Serum", container: "Plain (red) / SST" },
  { code: "NS1", param: "NS1", name: "Dengue NS1 antigen", sample: "Serum", container: "Plain (red) / SST" },
  { code: "MP", param: "MP", name: "Malaria parasite", sample: "Whole blood", container: "EDTA (lavender)" },
  { code: "CA", param: "CA", name: "Serum calcium", sample: "Serum", container: "Plain (red) / SST" },
];

/**
 * Loads everything not already in the master (matched by code). Safe to run
 * twice: existing codes are skipped and nothing is overwritten.
 */
export async function loadStarterCatalogue(master: Master, onProgress: (done: number, total: number, label: string) => void) {
  const params = new Map(master.parameters.map((p) => [p.code, p.id]));
  const panels = new Map(master.panels.map((p) => [p.code, p.id]));
  const testCodes = new Set(master.tests.map((t) => t.code));
  const total = STARTER_PARAMETERS.length + STARTER_PANELS.length * 2 + STARTER_SINGLE_TESTS.length;
  let done = 0;
  const step = (label: string) => onProgress(++done, total, label);

  for (const [i, p] of STARTER_PARAMETERS.entries()) {
    if (!params.has(p.code)) {
      const id = await saveParameter(
        {
          code: p.code,
          name: p.name,
          department: p.dept,
          result_type: p.type ?? "numeric",
          unit: p.unit ?? null,
          decimals: p.dec ?? 0,
          options: p.options ?? [],
          formula: p.formula ?? null,
          is_active: true,
          sort_order: 100 + i,
        },
        p.ranges ?? [],
      );
      params.set(p.code, id);
    }
    step(p.name);
  }

  const subFor = new Map(STARTER_PARAMETERS.filter((p) => p.sub).map((p) => [p.code, p.sub!]));
  for (const pn of STARTER_PANELS) {
    if (!panels.has(pn.code)) {
      const id = await savePanel(
        { code: pn.code, name: pn.name, department: pn.dept, is_active: true, new_page: false },
        pn.params.filter((c) => params.has(c)).map((c) => ({ parameter_id: params.get(c)!, subheading: subFor.get(c) ?? null })),
      );
      panels.set(pn.code, id);
    }
    step(pn.name);
  }

  for (const pn of STARTER_PANELS) {
    const code = pn.code === "HBA1C_P" ? "HBA1C" : pn.code === "IRONP" ? "IRON" : pn.code;
    if (pn.test && !testCodes.has(code)) {
      await saveTest({ code, name: pn.test.name, price_inr: 0, sample_type: pn.test.sample, container: pn.test.container, category: pn.dept, is_active: true }, [{ panel_id: panels.get(pn.code)!, parameter_id: null }], []);
      testCodes.add(code);
    }
    step(pn.test?.name ?? pn.name);
  }

  for (const t of STARTER_SINGLE_TESTS) {
    if (!testCodes.has(t.code) && params.has(t.param)) {
      await saveTest({ code: t.code, name: t.name, price_inr: 0, sample_type: t.sample, container: t.container, category: null, is_active: true }, [{ panel_id: null, parameter_id: params.get(t.param)! }], []);
      testCodes.add(t.code);
    }
    step(t.name);
  }
}

/* ---------- Updating a catalogue loaded earlier ---------- */

/** What the first starter catalogue had, so an update only replaces values nobody has edited. */
const FIRST_VERSION: Record<string, { formula?: string | null; ranges?: R[] }> = {
  RBC: { ranges: sexed([4.5, 5.5], [3.8, 4.8]) },
  PCV: { ranges: sexed([40, 50], [36, 46]) },
  MCV: { formula: null },
  MCH: { formula: null },
  MCHC: { formula: null },
  TLC: { ranges: [any(4000, 11000, { critical_low: 2000, critical_high: 30000 })] },
  ESR: { ranges: sexed([0, 15], [0, 20]) },
  EAG: { ranges: [] },
  HDL: { ranges: sexed([40, 1000], [50, 1000], { display_text: "Low risk: 40 and above (men), 50 and above (women)" }) },
  LDL: { formula: "{TCHOL} - {HDL} - {TG} / 5" },
  VLDL: { formula: "{TG} / 5", ranges: [any(5, 40)] },
  CHOLHDL: { ranges: [any(null, 5)] },
  ALP: { ranges: [{ ...any(40, 130), age_min_days: ADULT }] },
  GGT: { ranges: sexed([0, 60], [0, 40]) },
  BUN: { ranges: [any(7, 20)] },
  CREAT: { ranges: sexed([0.7, 1.3], [0.6, 1.1], { critical_high: 7 }) },
  URIC: { ranges: sexed([3.5, 7.2], [2.6, 6]) },
  IRON: { ranges: sexed([65, 175], [50, 170]) },
  // Added in the second version; 0% basophils is normal, so the low limit became 0.
  ABC: { ranges: [any(20, 100)] },
};

const rangeKey = (rs: Array<Partial<R>>) =>
  JSON.stringify(
    rs
      .map((r) => [r.sex, r.age_min_days, r.age_max_days, r.low ?? null, r.high ?? null, r.critical_low ?? null, r.critical_high ?? null, r.display_text ?? null, [...(r.normal_values ?? [])].sort()])
      .map((x) => JSON.stringify(x))
      .sort(),
  );
const num = (v: unknown) => (v == null ? null : Number(v));
const clean = (rs: Array<Partial<R>>): R[] =>
  rs.map((r) => ({
    sex: r.sex ?? "any",
    age_min_days: Number(r.age_min_days ?? 0),
    age_max_days: Number(r.age_max_days ?? MAX),
    low: num(r.low),
    high: num(r.high),
    critical_low: num(r.critical_low),
    critical_high: num(r.critical_high),
    display_text: r.display_text ?? null,
    normal_values: r.normal_values ?? [],
  }));

export type CatalogueChange = { kind: "add" | "formula" | "ranges" | "panel"; label: string; detail: string };

/**
 * Lists what an update would change in a catalogue loaded earlier: new
 * calculated values and parameters, auto-fill formulas, filled-in ranges and
 * the panels that gain them. Anything the lab has edited is left alone.
 */
export function planCatalogueUpdate(master: Master): CatalogueChange[] {
  const byCode = new Map(master.parameters.map((p) => [p.code, p]));
  const out: CatalogueChange[] = [];
  for (const sp of STARTER_PARAMETERS) {
    const have = byCode.get(sp.code);
    if (!have) {
      out.push({ kind: "add", label: sp.name, detail: sp.formula ? `Calculated: ${sp.formula}` : "New parameter" });
      continue;
    }
    const was = FIRST_VERSION[sp.code];
    if (!was) continue;
    if (was.formula !== undefined && (have.formula ?? null) === was.formula && (sp.formula ?? null) !== (have.formula ?? null)) {
      out.push({ kind: "formula", label: sp.name, detail: `${sp.type === "calculated" ? "Formula" : "Auto-fill"}: ${sp.formula}` });
    }
    if (was.ranges && rangeKey(clean(have.lab_reference_ranges ?? [])) === rangeKey(clean(was.ranges)) && rangeKey(clean(sp.ranges ?? [])) !== rangeKey(clean(was.ranges))) {
      out.push({ kind: "ranges", label: sp.name, detail: "Reference ranges updated" });
    }
  }
  for (const pn of STARTER_PANELS) {
    const panel = master.panels.find((p) => p.code === pn.code);
    if (!panel) continue;
    const inPanel = new Set((panel.lab_panel_parameters ?? []).map((pp) => master.parameters.find((p) => p.id === pp.parameter_id)?.code));
    const adds = pn.params.filter((c) => !inPanel.has(c));
    if (adds.length) out.push({ kind: "panel", label: pn.name, detail: `Adds ${adds.map((c) => STARTER_PARAMETERS.find((p) => p.code === c)?.name ?? c).join(", ")}` });
  }
  return out;
}

/** Applies planCatalogueUpdate. Safe to run twice. */
export async function applyCatalogueUpdate(master: Master, onProgress: (done: number, total: number, label: string) => void) {
  const plan = planCatalogueUpdate(master);
  const total = plan.length;
  let done = 0;
  const step = (label: string) => onProgress(++done, total, label);
  const ids = new Map(master.parameters.map((p) => [p.code, p.id]));
  const byCode = new Map(master.parameters.map((p) => [p.code, p]));

  for (const [i, sp] of STARTER_PARAMETERS.entries()) {
    const have = byCode.get(sp.code);
    if (!have) {
      const id = await saveParameter(
        { code: sp.code, name: sp.name, department: sp.dept, result_type: sp.type ?? "numeric", unit: sp.unit ?? null, decimals: sp.dec ?? 0, options: sp.options ?? [], formula: sp.formula ?? null, is_active: true, sort_order: 100 + i },
        sp.ranges ?? [],
      );
      ids.set(sp.code, id);
      step(sp.name);
      continue;
    }
    const was = FIRST_VERSION[sp.code];
    if (!was) continue;
    const newFormula = was.formula !== undefined && (have.formula ?? null) === was.formula && (sp.formula ?? null) !== (have.formula ?? null);
    const newRanges = Boolean(was.ranges) && rangeKey(clean(have.lab_reference_ranges ?? [])) === rangeKey(clean(was.ranges!)) && rangeKey(clean(sp.ranges ?? [])) !== rangeKey(clean(was.ranges!));
    if (!newFormula && !newRanges) continue;
    await saveParameter(
      { id: have.id, code: have.code, name: have.name, formula: newFormula ? (sp.formula ?? null) : have.formula },
      newRanges ? (sp.ranges ?? []) : clean(have.lab_reference_ranges ?? []),
    );
    if (newFormula) step(sp.name);
    if (newRanges) step(sp.name);
  }

  const subFor = new Map(STARTER_PARAMETERS.filter((p) => p.sub).map((p) => [p.code, p.sub!]));
  for (const pn of STARTER_PANELS) {
    const panel = master.panels.find((p) => p.code === pn.code);
    if (!panel) continue;
    const items = [...(panel.lab_panel_parameters ?? [])]
      .sort((a, b) => a.position - b.position)
      .map((pp) => ({ parameter_id: pp.parameter_id, subheading: pp.subheading, code: master.parameters.find((p) => p.id === pp.parameter_id)?.code }));
    const missing = pn.params.filter((c) => !items.some((it) => it.code === c) && ids.has(c));
    if (!missing.length) continue;
    // New values go straight after the one before them in the starter order; the lab's own order is kept.
    for (const c of missing) {
      const before = pn.params.slice(0, pn.params.indexOf(c)).reverse().find((b) => items.some((it) => it.code === b));
      const at = before ? items.findIndex((it) => it.code === before) + 1 : items.length;
      items.splice(at, 0, { parameter_id: ids.get(c)!, subheading: subFor.get(c) ?? null, code: c });
    }
    // A new subheading (such as Absolute counts) must not swallow the rows after it.
    for (const it of items) if (!it.subheading && it.code && subFor.has(it.code) && missing.some((m) => subFor.has(m))) it.subheading = subFor.get(it.code)!;
    await savePanel(
      { id: panel.id, code: panel.code, name: panel.name },
      items.map(({ parameter_id, subheading }) => ({ parameter_id, subheading })),
    );
    step(pn.name);
  }
}
