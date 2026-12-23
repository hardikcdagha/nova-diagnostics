import { connect } from "./connection";

// Browser/client-side Supabase client (anon key + RLS enforced)
// Types are available via @/lib/supabase/types for explicit casting where needed
export const supabase = connect();
