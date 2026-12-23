import type { NextConfig } from "next";

import { SUPABASE_URL, SUPABASE_ANON_KEY, NOVA_CLINIC } from "./scripts/public-config.cjs";

const nextConfig: NextConfig = {
  output: "export",
  // trailingSlash: true makes Next.js emit out/r/index.html (not out/r.html)
  // so Cloudflare Worker can serve it at /r/index.html for the /r/[token] shell route.
  trailingSlash: true,
  images: {
    unoptimized: true,
  },
  env: {
    NEXT_PUBLIC_SUPABASE_URL: SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: SUPABASE_ANON_KEY,
    NEXT_PUBLIC_NOVA_CLINIC: NOVA_CLINIC,
  },
};

export default nextConfig;
