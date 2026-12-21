// Each deployment has one business identity. Database policies authorize every request.
export const org = process.env.NEXT_PUBLIC_CRM_ORG || "nova";
export const nova = org === "nova";
export const company = nova
  ? "Nova Diagnostics"
  : process.env.NEXT_PUBLIC_CRM_NAME || org;
export const industry = nova
  ? "healthcare"
  : process.env.NEXT_PUBLIC_CRM_INDUSTRY || "general";
export const currency = nova
  ? "INR"
  : process.env.NEXT_PUBLIC_CRM_CURRENCY || "USD";
export const zone = nova
  ? "Asia/Kolkata"
  : process.env.NEXT_PUBLIC_CRM_ZONE || "UTC";
