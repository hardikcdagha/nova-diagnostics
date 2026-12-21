import { mkdirSync, copyFileSync, cpSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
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
