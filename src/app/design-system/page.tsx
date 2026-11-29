import type { Metadata } from "next";
import { notFound } from "next/navigation";

export const metadata: Metadata = {
  title: "Design system",
  robots: { index: false, follow: false },
};

/**
 * Internal reference page for the component kit. Only served in local
 * development; production builds render a 404 and leave the preview code out.
 */
export default async function DesignSystemPage() {
  if (process.env.NODE_ENV === "production") notFound();
  const { KitPreview } = await import("./KitPreview");
  return <KitPreview />;
}
