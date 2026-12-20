import type { ReactNode } from "react";
import Link from "next/link";

export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="nova-auth">
      <div>
        <p className="text-accent font-semibold uppercase tracking-widest text-sm">My Nova</p>
        <h2>Your reports, <em>in one place.</em></h2>
        <p>View past reports and manage visits for your family.</p>
        <Link href="/reports/" className="nova-more">Find a single report with your receipt</Link>
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
