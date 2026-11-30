"use client";

/**
 * Header of Orders & reports. The menu opens Released reports (every report
 * PDF, including EzyReports uploads, with lab no., amount and balance). The
 * day-by-day Orders list has no tab; it is reached from Home ("Results
 * pending") and still uses this header.
 */

import type { ReactNode } from "react";
import { ClipboardList, FileText } from "lucide-react";

const TABS = [
  { key: "reports", href: "/admin/reports/", label: "Released reports", icon: FileText, hint: "Every released report, including EzyReports uploads. Share, re-send or revoke a link." },
  { key: "orders", href: "/admin/lab/", label: "Orders", icon: ClipboardList, hint: "Every registration by day, from sample to published report." },
] as const;

export function OrdersReportsHeader({ active, actions }: { active: "orders" | "reports"; actions?: ReactNode }) {
  const current = TABS.find((t) => t.key === active)!;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-fg">Orders &amp; reports</h1>
          <p className="mt-1 text-sm text-fg-subtle">{current.hint}</p>
        </div>
        {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
      </div>
    </div>
  );
}
