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
import { planPanel, planParameter, queueUpdate } from "./reportUpdates";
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
  { code: "PCV", name: "Haematocrit (PCV)", unit: "%", dec: 1, dept: H, sub: "RBC indices", ranges: [...sexed([40, 50], [36, 46]), kid(35, 45)] },
  // Red cell indices fill themselves from Hb, RBC and PCV; staff can type the analyser's value over them.
  { code: "MCV", name: "MCV", unit: "fL", dec: 1, dept: H, formula: "{PCV} / {RBC} * 10", ranges: [any(78, 92)] },
  { code: "MCH", name: "MCH", unit: "pg", dec: 1, dept: H, formula: "{HB} / {RBC} * 10", ranges: [any(28, 32)] },
  { code: "MCHC", name: "MCHC", unit: "g/dL", dec: 1, dept: H, formula: "{HB} / {PCV} * 100", ranges: [any(32, 37)] },
  { code: "RDW", name: "RDW-CV", unit: "%", dec: 1, dept: H, ranges: [any(11.6, 14)] },
  { code: "TLC", name: "Total leucocyte count", unit: "/cumm", dec: 0, dept: H, ranges: [{ ...any(5000, 10000, { critical_low: 2000, critical_high: 30000 }), age_min_days: ADULT }, kid(4500, 13500, { critical_low: 2000, critical_high: 30000 })] },
  { code: "NEUT", name: "Neutrophils", unit: "%", dec: 0, dept: H, sub: "WBC differential count", ranges: [any(60, 75)] },
  { code: "LYMPH", name: "Lymphocytes", unit: "%", dec: 0, dept: H, ranges: [any(20, 40)] },
  { code: "MONO", name: "Monocytes", unit: "%", dec: 0, dept: H, ranges: [any(2, 5)] },
  { code: "EOS", name: "Eosinophils", unit: "%", dec: 0, dept: H, ranges: [any(0, 6)] },
  { code: "BASO", name: "Basophils", unit: "%", dec: 0, dept: H, ranges: [any(0, 1)] },
  { code: "ANC", name: "Absolute neutrophil count", unit: "/cumm", dec: 0, dept: H, sub: "Absolute counts", type: "calculated", formula: "{TLC} * {NEUT} / 100", ranges: [any(2000, 7000, { critical_low: 500 })] },
  { code: "ALC", name: "Absolute lymphocyte count", unit: "/cumm", dec: 0, dept: H, type: "calculated", formula: "{TLC} * {LYMPH} / 100", ranges: [any(1000, 3000)] },
  { code: "AMC", name: "Absolute monocyte count", unit: "/cumm", dec: 0, dept: H, type: "calculated", formula: "{TLC} * {MONO} / 100", ranges: [any(200, 1000)] },
  { code: "AEC", name: "Absolute eosinophil count", unit: "/cumm", dec: 0, dept: H, type: "calculated", formula: "{TLC} * {EOS} / 100", ranges: [any(20, 500)] },
  { code: "ABC", name: "Absolute basophil count", unit: "/cumm", dec: 0, dept: H, type: "calculated", formula: "{TLC} * {BASO} / 100", ranges: [any(0, 100)] },
  // Peripheral smear findings, picked from a list.
  { code: "PS_WBC", name: "Abnormalities of leucocytes", type: "option", options: ["Normal", "Leucocytosis", "Eosinophilia", "Leucopenia", "Neutrophilic leucocytosis"], dept: H, sub: "Peripheral smear findings" },
  { code: "PS_RBC", name: "Abnormalities of erythrocytes", type: "option", options: ["Normal", "Mild Hypochromia", "Micro,hypo(+)", "Hypo(+)"], dept: H },
  { code: "PS_PLT", name: "Platelets on smear", type: "option", options: ["Adequate", "Reduced"], dept: H },
  { code: "PLT", name: "Platelet count", unit: "/cumm", dec: 0, dept: H, ranges: [any(150000, 450000, { critical_low: 50000, critical_high: 1000000 })] },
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
  // Added after the first catalogue: tests the lab already reports (from released reports) and other routine tests.
  // Coagulation
  { code: "PT", name: "Prothrombin time (patient)", unit: "seconds", dec: 1, dept: H, ranges: [any(11, 13.5)] },
  { code: "PT_CTRL", name: "Prothrombin time (control)", unit: "seconds", dec: 1, dept: H, type: "text" },
  { code: "INR", name: "INR", unit: "", dec: 2, dept: H, ranges: [text("0.8 to 1.2 (on anticoagulants usually 2.0 to 3.0)", 0.8, 1.2)] },
  { code: "BT", name: "Bleeding time", unit: "min", type: "text", dept: H, ranges: [text("1 to 5 min")] },
  { code: "CT", name: "Clotting time", unit: "min", type: "text", dept: H, ranges: [text("4 to 9 min")] },
  { code: "RETIC", name: "Reticulocyte count", unit: "%", dec: 1, dept: H, ranges: [any(0.5, 2.5)] },
  { code: "PS", name: "Peripheral blood smear", type: "memo", dept: H },

  // Biochemistry
  { code: "MG", name: "Magnesium", unit: "mg/dL", dec: 1, dept: B, ranges: [any(1.6, 2.6)] },
  { code: "PHOS", name: "Phosphorus", unit: "mg/dL", dec: 1, dept: B, ranges: [{ ...any(2.5, 4.5), age_min_days: ADULT }, kid(4, 7)] },
  { code: "AMYL", name: "Amylase", unit: "U/L", dec: 0, dept: B, ranges: [any(28, 100)] },
  { code: "LIPASE", name: "Lipase", unit: "U/L", dec: 0, dept: B, ranges: [any(13, 60)] },
  { code: "FERR", name: "Ferritin", unit: "ng/mL", dec: 1, dept: IM, ranges: sexed([30, 400], [13, 150]) },

  // Hormones
  { code: "FT3", name: "Free T3 (FT3)", unit: "pg/mL", dec: 2, dept: IM, ranges: [any(2, 4.4)] },
  { code: "FT4", name: "Free T4 (FT4)", unit: "ng/dL", dec: 2, dept: IM, ranges: [any(0.93, 1.7)] },
  { code: "BHCG", name: "Beta hCG (quantitative)", unit: "mIU/mL", dec: 1, dept: IM, ranges: [text("Non-pregnant women below 5; 5 to 25 borderline (repeat in 48 hours); pregnancy above 25", null, 5)] },
  { code: "PSA", name: "PSA, total", unit: "ng/mL", dec: 2, dept: IM, ranges: [any(null, 4)] },

  // Serology
  { code: "WID_TO", name: "S. Typhi 'O'", type: "option", options: ["Nil", "1:60", "1:120", "1:240"], dept: S, ranges: [normal("Nil", "1:20", "1:40")] },
  { code: "WID_TH", name: "S. Typhi 'H'", type: "option", options: ["Nil", "1:60", "1:120", "1:240"], dept: S, ranges: [normal("Nil", "1:20", "1:40", "1:80")] },
  { code: "WID_AH", name: "S. Paratyphi 'AH'", type: "option", options: ["Nil", "1:60", "1:120", "1:240"], dept: S, ranges: [normal("Nil", "1:20", "1:40", "1:80")] },
  { code: "WID_BH", name: "S. Paratyphi 'BH'", type: "option", options: ["Nil", "1:60", "1:120", "1:240"], dept: S, ranges: [normal("Nil", "1:20", "1:40", "1:80")] },
  { code: "MAL_PV", name: "Plasmodium vivax antigen", type: "option", options: ["Negative", "Positive"], dept: S, ranges: [normal("Negative")] },
  { code: "MAL_PF", name: "Plasmodium falciparum antigen", type: "option", options: ["Negative", "Positive"], dept: S, ranges: [normal("Negative")] },
  { code: "DEN_IGM", name: "Dengue IgM antibody", type: "option", options: ["Negative", "Positive"], dept: S, ranges: [normal("Negative")] },
  { code: "DEN_IGG", name: "Dengue IgG antibody", type: "option", options: ["Negative", "Positive"], dept: S, ranges: [normal("Negative")] },
  { code: "TYP_IGM", name: "S. Typhi IgM", type: "option", options: ["Negative", "Positive"], dept: S, ranges: [normal("Negative")] },
  { code: "TYP_IGG", name: "S. Typhi IgG", type: "option", options: ["Negative", "Positive"], dept: S, ranges: [normal("Negative")] },
  { code: "RA", name: "RA factor (rheumatoid factor)", type: "option", options: ["Negative", "Positive"], dept: S, ranges: [normal("Negative")] },
  { code: "HIV", name: "HIV I and II antibodies", type: "option", options: ["Non-reactive", "Reactive"], dept: S, ranges: [normal("Non-reactive")] },
  { code: "HBSAG", name: "HBsAg (hepatitis B surface antigen)", type: "option", options: ["Non-reactive", "Reactive"], dept: S, ranges: [normal("Non-reactive")] },
  { code: "HCV", name: "Anti-HCV antibodies", type: "option", options: ["Non-reactive", "Reactive"], dept: S, ranges: [normal("Non-reactive")] },
  { code: "VDRL", name: "VDRL", type: "option", options: ["Non-reactive", "Reactive"], dept: S, ranges: [normal("Non-reactive")] },
  { code: "UPT", name: "Urine pregnancy test", type: "option", options: ["Negative", "Positive"], dept: C },

  // Stool routine
  { code: "ST_COLOUR", name: "Colour", type: "option", options: ["Brown", "Yellow", "Green", "Black", "Clay", "Red"], dept: C, sub: "Physical examination", ranges: [normal("Brown", "Yellow")] },
  { code: "ST_CONS", name: "Consistency", type: "option", options: ["Formed", "Semi-formed", "Loose", "Watery", "Hard"], dept: C, ranges: [normal("Formed", "Semi-formed")] },
  { code: "ST_MUCUS", name: "Mucus", type: "option", options: ["Absent", "Present"], dept: C, ranges: [normal("Absent")] },
  { code: "ST_BLOOD", name: "Visible blood", type: "option", options: ["Absent", "Present"], dept: C, ranges: [normal("Absent")] },
  { code: "ST_OCCULT", name: "Occult blood", type: "option", options: ["Negative", "Positive"], dept: C, sub: "Chemical examination", ranges: [normal("Negative")] },
  { code: "ST_OVA", name: "Ova", type: "text", dept: C, sub: "Microscopic examination", ranges: [text("Not seen")] },
  { code: "ST_CYST", name: "Cysts", type: "text", dept: C, ranges: [text("Not seen")] },
  { code: "ST_PUS", name: "Pus cells", unit: "/hpf", type: "text", dept: C, ranges: [text("0 to 2")] },
  { code: "ST_RBC", name: "Red blood cells", unit: "/hpf", type: "text", dept: C, ranges: [text("Nil")] },

  // Blood sugar with urine (the lab's "Bl. Sugar (F & PP)") and glucose tolerance
  { code: "U_SUG_F", name: "Urine sugar (fasting sample)", type: "option", options: ["Absent", "Trace", "+", "++", "+++", "++++", "Not provided"], dept: B, ranges: [normal("Absent")] },
  { code: "U_ACE_F", name: "Urine acetone (fasting sample)", type: "option", options: ["Absent", "Present", "Not provided"], dept: B, ranges: [normal("Absent")] },
  { code: "U_SUG_PP", name: "Urine sugar (post-lunch sample)", type: "option", options: ["Absent", "Trace", "+", "++", "+++", "++++", "Not provided"], dept: B, ranges: [normal("Absent")] },
  { code: "U_ACE_PP", name: "Urine acetone (post-lunch sample)", type: "option", options: ["Absent", "Present", "Not provided"], dept: B, ranges: [normal("Absent")] },
  { code: "GLU_1H", name: "Glucose, 1 hour after 75 g glucose", unit: "mg/dL", dec: 0, dept: B, ranges: [any(null, 180)] },
  { code: "GLU_2H", name: "Glucose, 2 hours after 75 g glucose", unit: "mg/dL", dec: 0, dept: B, ranges: [text("Normal below 140; impaired 140 to 199; diabetes 200 and above", null, 139)] },

  // Semen analysis: the lines, wording and order of the lab's own EzyReports "Semen routine" report.
  { code: "SEM_VOL", name: "Semen quantity in c.c.", unit: "mL", dec: 1, dept: C, sub: "Physical Examination" },
  { code: "SEM_COLOUR", name: "Colour", type: "text", dept: C },
  { code: "SEM_PH", name: "pH", unit: "", dec: 1, dept: C, ranges: [any(7.2, null)] },
  { code: "SEM_VISC", name: "Viscosity", type: "option", options: ["Normal", "Increased"], dept: C, ranges: [normal("Normal")] },
  { code: "SEM_LIQ", name: "Liquifaction (in mins)", type: "text", dept: C, ranges: [text("Within 30 min")] },
  { code: "SEM_CONC", name: "Total Sperm count (million/cu. mm.)", unit: "million/mL", dec: 0, dept: C, sub: "Semen Microscopy" },
  { code: "SEM_WHOLE", name: "Count in whole specimen", unit: "million", dec: 0, dept: C },
  { code: "SEM_TMOT", name: "Motile Sperms (% of Total sperms)", unit: "%", dec: 0, dept: C },
  { code: "SEM_MOT0", name: "Motility (On collection)", unit: "%", dec: 0, dept: C },
  { code: "SEM_MOT4", name: "Motility (at 4 hours)", unit: "%", dec: 0, dept: C },
  { code: "SEM_GRADE", name: "Grade of motility", type: "option", options: ["IV", "III", "II", "I"], dept: C },
  { code: "SEM_HEAD", name: "Abnormal Head (%)", dec: 0, dept: C, sub: "Morphological Abnormalities" },
  { code: "SEM_MID", name: "Abnormal Mid-piece (%)", dec: 0, dept: C },
  { code: "SEM_TAIL", name: "Abnormal Tail (%)", dec: 0, dept: C },
  { code: "SEM_MIXED", name: "Mixed Defects (%)", dec: 0, dept: C },
  { code: "SEM_ABN", name: "Total Percentage of abnormal sperms (%)", dec: 0, dept: C },
  { code: "SEM_IMM", name: "Immature Spermatozoa (per hpf)", type: "text", dept: C },
  { code: "SEM_PUS", name: "Pus Cells", type: "text", dept: C, ranges: [text("0 to 5")] },
  { code: "SEM_MACRO", name: "Macrophages per h.p.f.", type: "text", dept: C },
  { code: "SEM_FRUCT", name: "Fructose", type: "option", options: ["Present", "Absent"], dept: C },
];

type PanelSpec = { code: string; name: string; dept: string; params: string[]; test?: { name: string; sample: string; container: string; price?: number } };

export const STARTER_PANELS: PanelSpec[] = [
  { code: "CBC", name: "Complete blood count", dept: H, params: ["RBC", "HB", "PCV", "MCV", "MCH", "MCHC", "TLC", "NEUT", "EOS", "BASO", "LYMPH", "MONO", "PS_WBC", "PS_RBC", "PS_PLT", "PLT"], test: { name: "Complete blood count (CBC)", sample: "Whole blood", container: "EDTA (lavender)" } },
  { code: "LIPID", name: "Lipid profile", dept: B, params: ["TCHOL", "TG", "HDL", "LDL", "VLDL", "NONHDL", "CHOLHDL", "LDLHDL"], test: { name: "Lipid profile", sample: "Serum", container: "Plain (red) / SST" } },
  { code: "LFT", name: "Liver function test", dept: B, params: ["TBIL", "DBIL", "IBIL", "SGOT", "SGPT", "ASTALT", "ALP", "GGT", "TPROT", "ALB", "GLOB", "AGRATIO"], test: { name: "Liver function test (LFT)", sample: "Serum", container: "Plain (red) / SST" } },
  { code: "KFT", name: "Kidney function test", dept: B, params: ["UREA", "BUN", "CREAT", "BUNCREAT", "EGFR", "URIC", "CA", "NA", "K", "CL"], test: { name: "Kidney function test (KFT)", sample: "Serum", container: "Plain (red) / SST" } },
  { code: "ELEC", name: "Serum electrolytes", dept: B, params: ["NA", "K", "CL"], test: { name: "Serum electrolytes", sample: "Serum", container: "Plain (red) / SST" } },
  { code: "THYROID", name: "Thyroid profile (T3, T4, TSH)", dept: IM, params: ["T3", "T4", "TSH"], test: { name: "Thyroid profile (T3, T4, TSH)", sample: "Serum", container: "Plain (red) / SST" } },
  { code: "HBA1C_P", name: "Glycated haemoglobin", dept: B, params: ["HBA1C", "EAG"], test: { name: "HbA1c", sample: "Whole blood", container: "EDTA (lavender)" } },
  { code: "IRONP", name: "Iron studies", dept: B, params: ["IRON", "TIBC", "UIBC", "TSAT"], test: { name: "Iron studies", sample: "Serum", container: "Plain (red) / SST" } },
  { code: "BLOODGRP", name: "Blood group and Rh", dept: S, params: ["ABO", "RH"], test: { name: "Blood group and Rh", sample: "Whole blood", container: "EDTA (lavender)" } },
  { code: "URINE", name: "Urine routine examination", dept: C, params: ["U_COLOUR", "U_APPEAR", "U_PH", "U_SG", "U_PROT", "U_GLU", "U_KET", "U_BIL", "U_PUS", "U_EPI", "U_RBC", "U_CAST", "U_CRYS"], test: { name: "Urine routine and microscopy", sample: "Urine", container: "Sterile container" } },
  // Added after the first catalogue.
  { code: "UREABUN", name: "Blood urea and BUN", dept: B, params: ["UREA", "BUN"], test: { name: "Blood urea nitrogen (BUN) and blood urea", sample: "Serum", container: "Plain (red) / SST" } },
  { code: "BILI", name: "Serum bilirubin", dept: B, params: ["TBIL", "DBIL", "IBIL"], test: { name: "Serum bilirubin (total, direct, indirect)", sample: "Serum", container: "Plain (red) / SST" } },
  { code: "FTHYROID", name: "Free thyroid profile", dept: IM, params: ["FT3", "FT4", "TSH"], test: { name: "Free thyroid profile (FT3, FT4, TSH)", sample: "Serum", container: "Plain (red) / SST" } },
  { code: "WIDAL", name: "Widal test (slide agglutination)", dept: S, params: ["WID_TO", "WID_TH", "WID_AH", "WID_BH"], test: { name: "Widal test", sample: "Serum", container: "Plain (red) / SST" } },
  { code: "MALAG", name: "Malaria antigen (rapid card test)", dept: S, params: ["MAL_PV", "MAL_PF"], test: { name: "Malaria antigen, rapid (RMA / MAT)", sample: "Whole blood", container: "EDTA (lavender)" } },
  { code: "DENAB", name: "Dengue antibodies", dept: S, params: ["DEN_IGM", "DEN_IGG"], test: { name: "Dengue IgM and IgG antibodies", sample: "Serum", container: "Plain (red) / SST" } },
  { code: "DENPROF", name: "Dengue profile", dept: S, params: ["NS1", "DEN_IGM", "DEN_IGG"], test: { name: "Dengue profile (NS1, IgM, IgG)", sample: "Serum", container: "Plain (red) / SST" } },
  { code: "TYPHIDOT", name: "Typhi dot", dept: S, params: ["TYP_IGM", "TYP_IGG"], test: { name: "Typhi dot (S. Typhi IgM / IgG)", sample: "Serum", container: "Plain (red) / SST" } },
  { code: "HHH", name: "HIV, HBsAg and HCV", dept: S, params: ["HIV", "HBSAG", "HCV"], test: { name: "HIV, HBsAg, HCV (HHH)", sample: "Serum", container: "Plain (red) / SST" } },
  { code: "PTINR", name: "Prothrombin time", dept: H, params: ["PT", "PT_CTRL", "INR"], test: { name: "Prothrombin time (PT / INR)", sample: "Plasma", container: "Citrate (light blue)" } },
  { code: "BTCT", name: "Bleeding and clotting time", dept: H, params: ["BT", "CT"], test: { name: "Bleeding time and clotting time (BT / CT)", sample: "Capillary blood", container: "None (done at the bench)" } },
  { code: "AEC_P", name: "Absolute eosinophil count", dept: H, params: ["TLC", "EOS", "AEC"], test: { name: "Absolute eosinophil count (AEC)", sample: "Whole blood", container: "EDTA (lavender)" } },
  { code: "STOOL", name: "Stool routine examination", dept: C, params: ["ST_COLOUR", "ST_CONS", "ST_MUCUS", "ST_BLOOD", "ST_OCCULT", "ST_OVA", "ST_CYST", "ST_PUS", "ST_RBC"], test: { name: "Stool routine and microscopy", sample: "Stool", container: "Sterile stool container" } },
  { code: "BSFPP", name: "Bl. Sugar (F & PP)", dept: B, params: ["FBS", "U_SUG_F", "U_ACE_F", "PPBS", "U_SUG_PP", "U_ACE_PP"], test: { name: "Bl. Sugar (F & PP)", sample: "Plasma and urine", container: "Fluoride (grey) + urine container", price: 150 } },
  { code: "GTT2", name: "Glucose tolerance test (2 samples)", dept: B, params: ["FBS", "GLU_2H"], test: { name: "Glucose tolerance test (2 samples)", sample: "Plasma", container: "Fluoride (grey)", price: 120 } },
  { code: "GTT3", name: "Glucose tolerance test (3 samples)", dept: B, params: ["FBS", "GLU_1H", "GLU_2H"], test: { name: "Glucose tolerance test (3 samples)", sample: "Plasma", container: "Fluoride (grey)", price: 180 } },
  { code: "PROT", name: "Serum proteins", dept: B, params: ["TPROT", "ALB", "GLOB", "AGRATIO"], test: { name: "Serum proteins (total, albumin, globulin, A/G)", sample: "Serum", container: "Plain (red) / SST" } },
  { code: "SEMEN", name: "Semen analysis", dept: C, params: ["SEM_VOL", "SEM_COLOUR", "SEM_PH", "SEM_VISC", "SEM_LIQ", "SEM_CONC", "SEM_WHOLE", "SEM_TMOT", "SEM_MOT0", "SEM_MOT4", "SEM_GRADE", "SEM_HEAD", "SEM_MID", "SEM_TAIL", "SEM_MIXED", "SEM_ABN", "SEM_IMM", "SEM_PUS", "SEM_MACRO", "SEM_FRUCT"], test: { name: "Semen analysis", sample: "Semen", container: "Sterile container" } },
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
  // Added after the first catalogue.
  { code: "UREA", param: "UREA", name: "Blood urea", sample: "Serum", container: "Plain (red) / SST" },
  { code: "SGOT", param: "SGOT", name: "SGOT (AST)", sample: "Serum", container: "Plain (red) / SST" },
  { code: "SGPT", param: "SGPT", name: "SGPT (ALT)", sample: "Serum", container: "Plain (red) / SST" },
  { code: "MG", param: "MG", name: "Serum magnesium", sample: "Serum", container: "Plain (red) / SST" },
  { code: "PHOS", param: "PHOS", name: "Serum phosphorus", sample: "Serum", container: "Plain (red) / SST" },
  { code: "AMYL", param: "AMYL", name: "Serum amylase", sample: "Serum", container: "Plain (red) / SST" },
  { code: "LIPASE", param: "LIPASE", name: "Serum lipase", sample: "Serum", container: "Plain (red) / SST" },
  { code: "FERR", param: "FERR", name: "Ferritin", sample: "Serum", container: "Plain (red) / SST" },
  { code: "T3", param: "T3", name: "T3, total", sample: "Serum", container: "Plain (red) / SST" },
  { code: "T4", param: "T4", name: "T4, total", sample: "Serum", container: "Plain (red) / SST" },
  { code: "FT3", param: "FT3", name: "Free T3 (FT3)", sample: "Serum", container: "Plain (red) / SST" },
  { code: "FT4", param: "FT4", name: "Free T4 (FT4)", sample: "Serum", container: "Plain (red) / SST" },
  { code: "BHCG", param: "BHCG", name: "Beta hCG (quantitative)", sample: "Serum", container: "Plain (red) / SST" },
  { code: "PSA", param: "PSA", name: "PSA, total", sample: "Serum", container: "Plain (red) / SST" },
  { code: "RA", param: "RA", name: "RA factor", sample: "Serum", container: "Plain (red) / SST" },
  { code: "HIV", param: "HIV", name: "HIV I and II", sample: "Serum", container: "Plain (red) / SST" },
  { code: "HBSAG", param: "HBSAG", name: "HBsAg", sample: "Serum", container: "Plain (red) / SST" },
  { code: "HCV", param: "HCV", name: "Anti-HCV", sample: "Serum", container: "Plain (red) / SST" },
  { code: "VDRL", param: "VDRL", name: "VDRL", sample: "Serum", container: "Plain (red) / SST" },
  { code: "UPT", param: "UPT", name: "Urine pregnancy test (UPT)", sample: "Urine", container: "Sterile container" },
  { code: "HB", param: "HB", name: "Haemoglobin (Hb)", sample: "Whole blood", container: "EDTA (lavender)" },
  { code: "PLT", param: "PLT", name: "Platelet count", sample: "Whole blood", container: "EDTA (lavender)" },
  { code: "RETIC", param: "RETIC", name: "Reticulocyte count", sample: "Whole blood", container: "EDTA (lavender)" },
  { code: "PS", param: "PS", name: "Peripheral blood smear", sample: "Whole blood", container: "EDTA (lavender)" },
  // From the lab's own test and price list.
  { code: "ALP", param: "ALP", name: "Alkaline phosphatase", sample: "Serum", container: "Plain (red) / SST" },
  { code: "GGT", param: "GGT", name: "Gamma GT (GGT)", sample: "Serum", container: "Plain (red) / SST" },
  { code: "HDL", param: "HDL", name: "HDL cholesterol", sample: "Serum", container: "Plain (red) / SST" },
  { code: "TCHOL", param: "TCHOL", name: "Serum cholesterol", sample: "Serum", container: "Plain (red) / SST" },
  { code: "TG", param: "TG", name: "Serum triglycerides", sample: "Serum", container: "Plain (red) / SST" },
  { code: "NA", param: "NA", name: "Serum sodium", sample: "Serum", container: "Plain (red) / SST" },
  { code: "K", param: "K", name: "Serum potassium", sample: "Serum", container: "Plain (red) / SST" },
  { code: "CL", param: "CL", name: "Serum chloride", sample: "Serum", container: "Plain (red) / SST" },
  { code: "TLC", param: "TLC", name: "Leucocyte count (WBC)", sample: "Whole blood", container: "EDTA (lavender)" },
];

/**
 * Profiles: one billable test made of several groups and single tests, as
 * the lab sells them (names and prices from the lab's price list; contents
 * as commonly offered by Indian labs; the lab can change them in Test
 * catalogue). Items are panel codes or parameter codes.
 */
type ProfileSpec = { code: string; name: string; price: number; items: string[] };
export const STARTER_PROFILES: ProfileSpec[] = [
  { code: "CBCESR", name: "Complete blood count and ESR", price: 300, items: ["CBC", "ESR"] },
  { code: "CBCMP", name: "Complete blood count and MP", price: 300, items: ["CBC", "MP"] },
  { code: "FEVERP", name: "Fever profile", price: 550, items: ["CBC", "ESR", "MP", "WIDAL", "URINE"] },
  { code: "DIABP", name: "Diabetic profile", price: 900, items: ["FBS", "PPBS", "HBA1C_P", "CREAT", "URINE"] },
  { code: "ANCP", name: "Antenatal profile", price: 1000, items: ["CBC", "BLOODGRP", "RBS", "HIV", "HBSAG", "VDRL", "TSH", "URINE"] },
  { code: "PREOP", name: "Pre-operative profile", price: 400, items: ["CBC", "BTCT", "RBS", "HIV", "HBSAG", "HCV"] },
  { code: "EXECP", name: "Executive profile", price: 1400, items: ["CBC", "ESR", "FBS", "LIPID", "LFT", "KFT", "URINE", "TSH"] },
  { code: "JAUNDP", name: "Jaundice profile", price: 950, items: ["LFT", "HBSAG", "URINE"] },
  { code: "ANAEMP", name: "Anaemia profile", price: 400, items: ["CBC", "PS", "RETIC"] },
  { code: "BLEEDP", name: "Bleeding disorder profile", price: 400, items: ["BTCT", "PTINR", "PLT"] },
  { code: "BIOCHP", name: "Biochemical profile", price: 750, items: ["FBS", "UREA", "CREAT", "URIC", "TCHOL", "SGOT", "SGPT", "ALP"] },
  { code: "OBESP", name: "Obesity profile", price: 1200, items: ["LIPID", "FBS", "HBA1C_P", "TSH"] },
];

/** The billable test code made for a starter panel. */
const testCodeFor = (panelCode: string) => (panelCode === "HBA1C_P" ? "HBA1C" : panelCode === "IRONP" ? "IRON" : panelCode);

/** Starter tests (panel tests and single tests) not yet in the master, by name. */
export function missingStarterTests(master: Master): string[] {
  const have = new Set(master.tests.map((t) => t.code));
  return [
    ...STARTER_PANELS.filter((p) => p.test && !have.has(testCodeFor(p.code))).map((p) => p.test!.name),
    ...STARTER_SINGLE_TESTS.filter((t) => !have.has(t.code)).map((t) => t.name),
    ...STARTER_PROFILES.filter((p) => !have.has(p.code)).map((p) => `${p.name} (profile)`),
  ];
}

/**
 * Loads everything not already in the master (matched by code). Safe to run
 * twice: existing codes are skipped and nothing is overwritten.
 */
export async function loadStarterCatalogue(master: Master, onProgress: (done: number, total: number, label: string) => void) {
  const params = new Map(master.parameters.map((p) => [p.code, p.id]));
  const panels = new Map(master.panels.map((p) => [p.code, p.id]));
  const testCodes = new Set(master.tests.map((t) => t.code));
  const total = STARTER_PARAMETERS.length + STARTER_PANELS.length * 2 + STARTER_SINGLE_TESTS.length + STARTER_PROFILES.length;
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
    const code = testCodeFor(pn.code);
    if (pn.test && !testCodes.has(code)) {
      await saveTest({ code, name: pn.test.name, price_inr: pn.test.price ?? 0, sample_type: pn.test.sample, container: pn.test.container, category: pn.dept, is_active: true }, [{ panel_id: panels.get(pn.code)!, parameter_id: null }], []);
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

  for (const pf of STARTER_PROFILES) {
    if (!testCodes.has(pf.code)) {
      type Part = { panel_id: string | null; parameter_id: string | null };
      const components: Part[] = [];
      for (const c of pf.items) {
        if (panels.has(c)) components.push({ panel_id: panels.get(c)!, parameter_id: null });
        else if (params.has(c)) components.push({ panel_id: null, parameter_id: params.get(c)! });
      }
      if (components.length === pf.items.length) {
        await saveTest({ code: pf.code, name: pf.name, price_inr: pf.price, sample_type: "As per tests", container: null, category: "Profiles", is_active: true }, components, []);
        testCodes.add(pf.code);
      }
    }
    step(pf.name);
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
    const formula = newFormula ? (sp.formula ?? null) : have.formula;
    const ranges = clean(newRanges ? (sp.ranges ?? []) : (have.lab_reference_ranges ?? []));
    const reports = await planParameter(have, { ...have, formula }, ranges, []);
    await saveParameter({ id: have.id, code: have.code, name: have.name, formula }, ranges);
    queueUpdate(reports);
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
    const params = items.map(({ parameter_id, subheading }) => ({ parameter_id, subheading }));
    const reports = await planPanel(panel, panel, params);
    await savePanel({ id: panel.id, code: panel.code, name: panel.name }, params);
    queueUpdate(reports);
    step(pn.name);
  }
}
