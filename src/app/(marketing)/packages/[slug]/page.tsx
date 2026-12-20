import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PackageDetails } from "@/components/marketing/PackageDetails";
import { getPackageBySlug, packages } from "@/data/packages";

type PageProps = {
  params: Promise<{ slug: string }>;
};

export function generateStaticParams() {
  return packages.map((healthPackage) => ({ slug: healthPackage.slug }));
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const healthPackage = getPackageBySlug(slug);

  if (!healthPackage) {
    return {
      title: "Package Not Found",
    };
  }

  return {
    title: `${healthPackage.name}${/package$/i.test(healthPackage.name) ? "" : " Package"} in Vashi`,
    description: `Book ${healthPackage.name} at Nova Diagnostics in Vashi, Navi Mumbai. Check included tests, fasting requirement, report time and home collection availability.`,
    alternates: {
      canonical: `/packages/${healthPackage.slug}`,
    },
  };
}

export default async function PackageDetailPage({ params }: PageProps) {
  const { slug } = await params;
  const healthPackage = getPackageBySlug(slug);

  if (!healthPackage) {
    notFound();
  }

  return <PackageDetails healthPackage={healthPackage} />;
}
