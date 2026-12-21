import "../../src/components/layout/public-site.css";
import "./crm.css";
export const metadata = {
  robots: { index: false, follow: false },
  title: "Nova CRM",
};
export default function Root({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN">
      <body className="nova-public crmBody">{children}</body>
    </html>
  );
}
