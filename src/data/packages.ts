export type HealthPackage = {
  name: string;
  slug: string;
  code: string;
  idealFor: string;
  description: string;
  includedTests: string[];
  fasting: string;
  reportTime: string;
  actualPrice: number;
  christmasPrice: number;
  packagePrice: number;
  highlight?: string;
};

const fullBodyTests = [
  "CBC", "Urine routine", "Lipid profile", "Liver profile", "Kidney profile",
  "HIV", "HBsAg", "Fasting blood sugar (FBS)", "HbA1c", "Thyroid profile (T3, T4, TSH)",
];

export const packages: HealthPackage[] = [
  {
    name: "Basic Health Check",
    slug: "basic-health-check",
    code: "PKG_BASIC",
    idealFor: "First-time preventive screening",
    description:
      "A routine check of your blood count, urine, fasting blood sugar and selected liver and kidney markers.",
    includedTests: [
      "CBC", "Urine routine", "Fasting blood sugar (FBS)", "SGOT",
      "Alkaline phosphatase (ALP)", "Creatinine", "Blood urea nitrogen (BUN)",
    ],
    fasting: "Yes",
    reportTime: "Same day or next day",
    actualPrice: 1000,
    christmasPrice: 500,
    packagePrice: 800,
    highlight: "Simple starter checkup",
  },
  {
    name: "Full Body Checkup",
    slug: "full-body-checkup",
    code: "PKG_FULL",
    idealFor: "Annual family wellness review",
    description:
      "A broader preventive checkup combining commonly requested blood and urine screening groups.",
    includedTests: fullBodyTests,
    fasting: "Yes",
    reportTime: "Confirm with Nova",
    actualPrice: 4310,
    christmasPrice: 2500,
    packagePrice: 3000,
    highlight: "Popular preventive option",
  },
  {
    name: "Diabetes Care Package",
    slug: "diabetes-care-package",
    code: "PKG_DIABETES",
    idealFor: "Diabetes screening and follow-up",
    description:
      "Check fasting and post-meal blood sugar, HbA1c and creatinine in one package.",
    includedTests: ["Fasting blood sugar (FBS)", "Post-meal blood sugar", "HbA1c", "Creatinine"],
    fasting: "Yes",
    reportTime: "Same day or next day",
    actualPrice: 870,
    christmasPrice: 500,
    packagePrice: 600,
    highlight: "For regular monitoring",
  },
  {
    name: "Thyroid Care Package",
    slug: "thyroid-care-package",
    code: "PKG_THYROID",
    idealFor: "Thyroid screening and follow-up",
    description:
      "A thyroid profile and complete blood count for routine screening or follow-up.",
    includedTests: ["Thyroid profile (T3, T4, TSH)", "CBC"],
    fasting: "No",
    reportTime: "Same day or next day",
    actualPrice: 750,
    christmasPrice: 500,
    packagePrice: 600,
    highlight: "Thyroid profile and CBC",
  },
  {
    name: "Senior Citizen Health Check",
    slug: "senior-citizen-health-check",
    code: "PKG_SENIOR",
    idealFor: "Older adults and regular family monitoring",
    description:
      "All the tests in the Full Body Checkup, plus vitamin B12 and vitamin D3.",
    includedTests: [...fullBodyTests, "Vitamin B12", "Vitamin D3"],
    fasting: "Yes",
    reportTime: "Same day or next day",
    actualPrice: 7700,
    christmasPrice: 2900,
    packagePrice: 3500,
    highlight: "Home collection friendly",
  },
  {
    name: "Fever and Infection Panel",
    slug: "fever-and-infection-panel",
    code: "PKG_FEVER",
    idealFor: "Doctor-advised fever testing",
    description:
      "A blood and urine panel for fever evaluation, including dengue and malaria tests.",
    includedTests: ["CBC", "CRP", "Dengue", "Malaria", "Urine routine", "SGOT", "ESR"],
    fasting: "No",
    reportTime: "As advised",
    actualPrice: 1800,
    christmasPrice: 800,
    packagePrice: 1200,
    highlight: "Prescription guided",
  },
];

export function getPackageBySlug(slug: string) {
  return packages.find((healthPackage) => healthPackage.slug === slug);
}

export function getRelatedPackages(slug: string) {
  return packages.filter((healthPackage) => healthPackage.slug !== slug).slice(0, 3);
}
