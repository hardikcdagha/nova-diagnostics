import config from "../scripts/public-config.cjs";
import path from "node:path";
export default {
  output: "export",
  turbopack: { root: path.resolve(import.meta.dirname, "..") },
  env: {
    NEXT_PUBLIC_SUPABASE_URL: config.SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: config.SUPABASE_ANON_KEY,
  },
};
