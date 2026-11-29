"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, BadgeCheck, Boxes, ClipboardList, FileCheck2, UserPlus, Wallet } from "lucide-react";
import { Card } from "@/components/ds";
import { loadInventory, stockStatus } from "@/lib/lab/inventory";
import { rupees } from "@/lib/lab/logic";
import { staffSupabase } from "@/lib/supabase/staffClient";
import { startOfTodayISTIso, todayIST } from "@/lib/staff";

type Counts = { registered: number; pending: number; verify: number; publish: number; collected: number; stock: number };

/** Nova Lab at a glance for the Today page. Hidden if Nova Lab isn't set up. */
export function LabTodayStrip() {
  const [c, setC] = useState<Counts | null>(null);

  useEffect(() => {
    void (async () => {
      const visits = await staffSupabase.from("lab_visits").select("id, status, lab_results(status)").eq("visit_date", todayIST()).neq("status", "cancelled");
      if (visits.error) return;
      const rows = (visits.data ?? []) as Array<{ status: string; lab_results: Array<{ status: string }> }>;
      let pending = 0;
      let verify = 0;
      let publish = 0;
      for (const v of rows) {
        if (v.status === "published") continue;
        const rs = v.lab_results;
        if (!rs.length || rs.some((r) => r.status === "pending")) pending += 1;
        else if (rs.some((r) => r.status !== "verified")) verify += 1;
        else publish += 1;
      }
      const pays = await staffSupabase.from("lab_payments").select("amount_inr").gte("received_at", startOfTodayISTIso());
      const collected = ((pays.data ?? []) as Array<{ amount_inr: number }>).reduce((n, p) => n + Number(p.amount_inr), 0);
      let stock = 0;
      try {
        stock = (await loadInventory()).stock.filter((s) => s.is_active && ["out", "low", "expiring"].includes(stockStatus(s).key)).length;
      } catch {
        stock = 0;
      }
      setC({ registered: rows.length, pending, verify, publish, collected, stock });
    })();
  }, []);

  if (!c) return null;
  const items = [
    { href: "/admin/lab/register", icon: UserPlus, label: "Registered today", value: String(c.registered) },
    { href: "/admin/lab", icon: ClipboardList, label: "Results pending", value: String(c.pending), warn: c.pending > 0 },
    { href: "/admin/lab", icon: BadgeCheck, label: "To verify", value: String(c.verify), warn: c.verify > 0 },
    { href: "/admin/lab", icon: FileCheck2, label: "Ready to publish", value: String(c.publish), warn: c.publish > 0 },
    { href: "/admin/lab/daybook", icon: Wallet, label: "Collected today", value: rupees(c.collected) },
    { href: "/admin/lab/inventory", icon: Boxes, label: "Stock alerts", value: String(c.stock), warn: c.stock > 0 },
  ];
  return (
    <Card padded={false} className="overflow-hidden">
      <div className="flex items-center justify-between border-b border-line px-5 py-3">
        <h2 className="text-[0.9375rem] font-semibold text-fg">Nova Lab today</h2>
        <Link href="/admin/lab" className="inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline">
          Worklist <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </div>
      <ul className="grid grid-cols-2 divide-line sm:grid-cols-3 xl:grid-cols-6 xl:divide-x">
        {items.map(({ href, icon: Icon, label, value, warn }) => (
          <li key={label}>
            <Link href={href} className="flex h-full flex-col gap-1 px-5 py-4 transition-colors hover:bg-surface-muted">
              <span className="flex items-center gap-1.5 text-xs text-fg-subtle">
                <Icon className="size-3.5" aria-hidden="true" />
                {label}
              </span>
              <span className={`text-xl font-semibold tabular ${warn ? "text-warning" : "text-fg"}`}>{value}</span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}
