import type { Metadata } from "next";

export const metadata: Metadata = { title: "Privacy and data" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
