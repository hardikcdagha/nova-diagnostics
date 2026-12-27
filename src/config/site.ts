export type DoctorProfile = {
  name: string;
  phone: string;
  displayPhone: string;
  degree: string;
  /** Short role shown above the name, e.g. "Consultant pathologist". */
  role: string;
  /** One-line summary for cards. Keep factual; no new claims without owner approval. */
  summary: string;
  image: string;
  imageAvailable?: boolean;
  bio: string;
};

export const siteConfig = {
  businessName: "Nova Diagnostics",
  tagline: "Committed to Care!",
  description:
    "Book blood tests, health packages, prescription support and home sample collection with Nova Diagnostics in Vashi, Navi Mumbai.",
  url: "https://www.novadiagnosticslab.com",
  logoImage: "/images/nova-logo.jpg",
  phone: "+918433706778",
  displayPhone: "+91 8433706778",
  whatsappNumber: "918169202706",
  displayWhatsapp: "+91 8169202706",
  email: "contact@novadiagnosticslab.com",
  address:
    "Shop No. 27, Daffodils CHS, Plot No 1-1 & 1-2, Sector-14, Vashi, Navi Mumbai - 400703, Maharashtra, India",
  city: "Navi Mumbai",
  area: "Vashi",
  state: "Maharashtra",
  postalCode: "400703",
  country: "India",
  googleMapsUrl: "[ADD GOOGLE MAPS URL]",
  timings: "Monday–Saturday 8 am–10 pm · Sunday 8 am–1 pm IST",
  nablStatus: "not-claimed" as "not-claimed" | "in-process" | "accredited",
  doctors: [
    {
      name: "Chandresh Dagha",
      phone: "+918898989096",
      displayPhone: "+91 8898989096",
      degree: "MSc, Microbiology",
      role: "Leads Nova Diagnostics",
      summary: "Has led Nova Diagnostics for over 34 years, with a focus on careful, methodical laboratory work.",
      image: "/images/doctors/dr-chandresh-dagha.jpg",
      imageAvailable: true as boolean,
      bio: "Chandresh Dagha has led Nova Diagnostics for over 34 years, maintaining careful focus on diagnostic quality, methodical laboratory processes, and patient-centred care.",
    },
    {
      name: "Dr. Sujeet N. Singh",
      phone: "+919821173323",
      displayPhone: "+91 9821173323",
      degree: "MBBS, DPB, AFIH, MBA",
      role: "Consultant pathologist",
      summary: "Brings clinical expertise to Nova Diagnostics as the lab's consultant pathologist.",
      image: "/images/doctors/dr-sujit-singh.jpg",
      imageAvailable: true as boolean,
      bio: "Dr. Sujeet N. Singh brings clinical expertise to Nova Diagnostics as a consultant pathologist. Reg No: 2003/05/2155.",
    },
  ] satisfies DoctorProfile[],
  serviceAreas: [
    "Vashi",
    "Sanpada",
    "Kopar Khairane",
    "Turbhe",
    "Ghansoli",
    "Nerul",
    "Juinagar",
    "APMC area",
    "Nearby Navi Mumbai areas",
  ],
  popularTests: [
    "cbc",
    "thyroid-profile",
    "hba1c",
    "lipid-profile",
    "liver-function-test",
    "kidney-function-test",
    "vitamin-d",
    "vitamin-b12",
    "urine-routine",
    "fever-panel",
  ],
};

export const defaultWhatsappMessage =
  "Hello Nova Diagnostics, I would like to book a test.";

export const bookingReasons = [
  "Book test",
  "Home collection",
  "Prescription upload",
  "Package inquiry",
  "Doctor/corporate inquiry",
];

/** True when a config value is filled in (not empty or an "[ADD …]" placeholder). */
export function hasValue(value: string | null | undefined): value is string {
  return Boolean(value && value.trim() && !value.trim().startsWith("["));
}

/**
 * Home-collection service area by pincode. CONFIRM WITH THE OWNER before
 * launch: which pincodes the lab covers and the area names shown to patients.
 */
export const servicePincodes: Record<string, string> = {
  "400703": "Vashi",
  "400705": "Sanpada, Turbhe, Juinagar",
  "400706": "Nerul",
  "400709": "Kopar Khairane",
  "400701": "Ghansoli",
};

const clockLabel = (minute: number) =>
  `${Math.floor(minute / 60) % 12 || 12}:${String(minute % 60).padStart(2, "0")} ${minute < 720 ? "am" : "pm"}`;

// Local calendar dates in India. Every appointment must end by closing time.
export function hoursForDate(day: string, mode: "lab" | "home") {
  if (!day) return [];
  const sunday = new Date(day + "T00:00:00Z").getUTCDay() === 0;
  const duration = mode === "lab" ? 15 : 60;
  return Array.from({ length: (sunday ? 300 : 840) / duration }, (_, i) => {
    const start = 480 + i * duration;
    return clockLabel(start) + " to " + clockLabel(start + duration);
  });
}
export const bookingDaysAhead = 7;
