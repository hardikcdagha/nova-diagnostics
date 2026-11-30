"use client";

/**
 * One place for orders and reports: the header shared by the Orders tab
 * (every registration, by day) and the Released reports tab (every report
 * PDF, including EzyReports uploads), so they read as one screen.
 */

import Link from "next/link";
import type { ReactNode } from "react";
import { ClipboardList, FileText } from "lucide-react";
import { cn } from "@/lib/utils";

const TABS = [
  { key: "orders", href: "/admin/lab/", label: "Orders", icon: ClipboardList, hint: "Every registration by day, from sample to published report." },
  { key: "reports", href: "/admin/reports/", label: "Released reports", icon: FileText, hint: "Every released report, including EzyReports uploads. Share, re-send or revoke a link." },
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
      <nav aria-label="Orders and reports" className="flex gap-6 border-b border-line">
        {TABS.map((t) => {
          const on = t.key === active;
          const Icon = t.icon;
          return (
            <Link
              key={t.key}
              href={t.href}
              aria-current={on ? "page" : undefined}
              className={cn(
                "-mb-px inline-flex items-center gap-2 border-b-2 px-1 pb-2.5 text-sm font-medium transition-colors",
                on ? "border-fg text-fg" : "border-transparent text-fg-muted hover:border-line-strong hover:text-fg",
              )}
            >
              <Icon className="size-4" aria-hidden="true" />
              {t.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
