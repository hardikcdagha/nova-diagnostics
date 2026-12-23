import { connect } from "./connection";

/**
 * Staff/admin Supabase browser client.
 *
 * Uses a dedicated storageKey ("nova-staff-auth") so the staff session lives in
 * its own localStorage entry, completely isolated from the patient session.
 *
 * Signing in or out via this client does NOT touch "nova-patient-auth", and vice
 * versa. The two portals can be open in the same browser without interfering.
 *
 * All /admin pages and AdminLayoutShell must import from this module, NOT from
 * the shared @/lib/supabase/client.
 */
export const staffSupabase = connect({
  storageKey: process.env.NEXT_PUBLIC_CRM_BUILD === "1" ? "nova-crm-v1" : "nova-staff-auth",
  detectSessionInUrl: process.env.NEXT_PUBLIC_CRM_BUILD !== "1",
  persistSession: true,
  autoRefreshToken: true,
});
