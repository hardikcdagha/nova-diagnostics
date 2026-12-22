import "./theme.css";
import "./crm.css";
import "./staff.css";
export const metadata = {
  robots: { index: false, follow: false },
  title: "Nova CRM",
};
export default function Root({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN">
      <body className="crmBody">{children}</body>
    </html>
  );
}
