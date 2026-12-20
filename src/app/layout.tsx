import { VisitSelection } from "@/components/VisitSelection";
import type { Metadata, Viewport } from "next";
import { Inter, Newsreader } from "next/font/google";
import { siteConfig } from "@/config/site";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

const newsreader = Newsreader({
  variable: "--font-newsreader",
  subsets: ["latin"],
  display: "swap",
  style: ["normal", "italic"],
});

// White browser bar on phones, matching the site header.
export const viewport: Viewport = {
  themeColor: "#ffffff",
};

export const metadata: Metadata = {
  metadataBase: new URL(siteConfig.url),
  title: {
    default: "Nova Diagnostics | Blood Tests and Health Checkups in Vashi, Navi Mumbai",
    template: "%s | Nova Diagnostics",
  },
  description: siteConfig.description,
  // No title/description here: pages without their own Open Graph tags fall
  // back to their page title, instead of every page sharing as the homepage.
  openGraph: {
    siteName: siteConfig.businessName,
    locale: "en_IN",
    type: "website",
  },
  robots: {
    index: true,
    follow: true,
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en-IN" className={`${inter.variable} ${newsreader.variable}`}>
      <body><VisitSelection>{children}</VisitSelection></body>
    </html>
  );
}
