// NEXT_PUBLIC_* variables are baked into the JS bundle at build time.
// .env.local is gitignored, so CI/CD pipelines and fresh machines won't
// have it. These are the public (anon-role) Supabase credentials — safe
// to commit: equivalent to a "publishable key" and already embedded in
// every deployed bundle. Secret keys (service_role, Resend) are NEVER here.
const SUPABASE_URL =
  process.env.NEXT_PUBLIC_SUPABASE_URL ??
  "https://ciljgpxxlbowiicopmdk.supabase.co";

const SUPABASE_ANON_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNpbGpncHh4bGJvd2lpY29wbWRrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzg2MTA4MDQsImV4cCI6MjA5NDE4NjgwNH0.fZBn8G7ohVduUPjGx8Q-W202mfnAopI4HZE95I3smyk";

// The clinic's ID on the shared GrayEagle Labs project. Empty means Nova's own project.
const NOVA_CLINIC = process.env.NEXT_PUBLIC_NOVA_CLINIC ?? "";
const own = SUPABASE_URL === "https://ciljgpxxlbowiicopmdk.supabase.co";
// A half-switched build would send people to the wrong database. Stop it here.
if (NOVA_CLINIC ? own || !/^c[a-f0-9]{22}$/.test(NOVA_CLINIC) : !own)
  throw new Error("NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_NOVA_CLINIC must be switched together.");

module.exports = { SUPABASE_URL, SUPABASE_ANON_KEY, NOVA_CLINIC };
