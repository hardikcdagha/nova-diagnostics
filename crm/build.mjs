import { mkdirSync, copyFileSync, cpSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import config from "../scripts/public-config.cjs";
const root = fileURLToPath(new URL("../", import.meta.url));
process.chdir(root);
cpSync("public/fonts/nova", "crm/public/fonts/nova", { recursive: true });
mkdirSync("crm/public/images", { recursive: true });
for (const name of ["nova-logo-cropped.webp", "nova-lab-hero.webp"])
  copyFileSync("public/images/" + name, "crm/public/images/" + name);

if (
  !process.env.NEXT_PUBLIC_CRM_ORG ||
  process.env.NEXT_PUBLIC_CRM_ORG === "nova"
) {
  mkdirSync("crm/public/assets", { recursive: true });
  copyFileSync(
    "public/assets/letterhead.png",
    "crm/public/assets/letterhead.png",
  );
}
execFileSync(
  process.execPath,
  ["node_modules/next/dist/bin/next", "build", "crm"],
  { stdio: "inherit" },
);
// The security policy names the database the browser may talk to. Keep it on the
// project this build uses, or every request would be blocked.
const headers = readFileSync("crm/public/_headers", "utf8");
const own = "https://ciljgpxxlbowiicopmdk.supabase.co";
if (!headers.includes(own)) throw new Error("Review the CRM security policy");
writeFileSync("crm/out/_headers", headers.replaceAll(own, config.SUPABASE_URL));
