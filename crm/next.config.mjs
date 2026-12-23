import config from "../scripts/public-config.cjs";
import path from "node:path";
const nextConfig = {
  output: "export",
  trailingSlash: true,
  turbopack: { root: path.resolve(import.meta.dirname, "..") },
  env: {
    NEXT_PUBLIC_CRM_BUILD: "1",
    NEXT_PUBLIC_SUPABASE_URL: config.SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: config.SUPABASE_ANON_KEY,
    NEXT_PUBLIC_NOVA_CLINIC: config.NOVA_CLINIC,
  },
};

export default nextConfig;
