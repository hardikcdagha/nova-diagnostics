"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Boxes, ClipboardList, FileCheck2, TestTube2, Wallet } from "lucide-react";
import { Card, Segmented } from "@/components/ds";
import { loadInventory, stockStatus } from "@/lib/lab/inventory";
import { rupees } from "@/lib/lab/logic";
import { staffSupabase as db } from "@/lib/supabase/staffClient";
import { todayIST } from "@/lib/staff";
import { useStaff } from "@/components/admin/AdminLayoutShell";

type Period = "today" | "month";
type Counts = {
  patients: number;
  visits: number;
  cbcPatients: number;
  cbcLines: number;
  collect: number;
  pending: number;
  review: number;
  publish: number;
  critical: number;
  collected: number;
  stock: number;
};

const CRIT = new Set(["LL", "HH"]);

/**
 * Spec screen 02 (Today): period volumes including CBC, then the queues that
 * need someone now. Every figure opens the records behind it. Hidden if Nova
 * Lab isn't set up.
 */
export function LabTodayStrip() {
  const { role } = useStaff();
  const [period, setPeriod] = useState<Period>("today");
  const [c, setC] = useState<Counts | null>(null);

  useEffect(() => {
    void (async () => {
      const today = todayIST();
      const from = period === "today" ? today : `${today.slice(0, 8)}01`;
      const visits = await db
        .from("lab_visits")
        .select("id, patient_id, mobile, patient_name, status, collected_at, lab_visit_tests(status, lab_tests(code)), lab_results(id, status, flag)")
        .gte("visit_date", from)
        .lte("visit_date", today)
        .neq("status", "cancelled");
      if (visits.error) return;
      type Row = {
        id: string;
        patient_id: string | null;
        mobile: string | null;
        patient_name: string;
        status: string;
        collected_at: string | null;
        lab_visit_tests: Array<{ status: string; lab_tests: { code: string } | null }>;
        lab_results: Array<{ id: string; status: string; flag: string | null }>;
      };
      const rows = (visits.data ?? []) as unknown as Row[];
      const who = (r: Row) => r.patient_id ?? `${r.mobile ?? r.id}|${r.patient_name.toLowerCase()}`;
      const isCbc = (t: Row["lab_visit_tests"][number]) => t.status !== "cancelled" && t.lab_tests?.code === "CBC";
      let pending = 0;
      let review = 0;
      let publish = 0;
      let collect = 0;
      const criticalIds: string[] = [];
      for (const r of rows) {
        if (!r.collected_at && r.status === "registered") collect += 1;
        r.lab_results.filter((x) => x.flag && CRIT.has(x.flag)).forEach((x) => criticalIds.push(x.id));
        if (r.status === "published") continue;
        const rs = r.lab_results;
        if (!rs.length || rs.some((x) => x.status === "pending")) pending += 1;
        else if (rs.some((x) => x.status !== "verified")) review += 1;
        else publish += 1;
      }
      let critical = criticalIds.length;
      if (criticalIds.length) {
        const calls = await db.from("lab_critical_calls").select("result_id").in("result_id", criticalIds);
        if (!calls.error) critical = criticalIds.filter((id) => !(calls.data ?? []).some((x: { result_id: string }) => x.result_id === id)).length;
      }
      const pays = await db
        .from("lab_payments")
        .select("amount_inr")
        .gte("received_at", new Date(`${from}T00:00:00+05:30`).toISOString());
      const collected = ((pays.data ?? []) as Array<{ amount_inr: number }>).reduce((n, p) => n + Number(p.amount_inr), 0);
      let stock = 0;
      try {
        stock = (await loadInventory()).stock.filter((s) => s.is_active && ["out", "low", "expiring"].includes(stockStatus(s).key)).length;
      } catch {
        stock = 0;
      }
      setC({
        patients: new Set(rows.map(who)).size,
        visits: rows.length,
        cbcPatients: new Set(rows.filter((r) => r.lab_visit_tests.some(isCbc)).map(who)).size,
        cbcLines: rows.reduce((n, r) => n + r.lab_visit_tests.filter(isCbc).length, 0),
        collect,
        pending,
        review,
        publish,
        critical,
        collected,
        stock,
      });
    })();
  }, [period]);

  if (!c) return null;
  const volume = [
    { label: "Unique patients", value: c.patients },
    { label: "Visits", value: c.visits },
    { label: "Patients with CBC", value: c.cbcPatients },
    { label: "CBC tests", value: c.cbcLines },
  ];
  const queues = [
    { href: "/admin/lab/collection", icon: TestTube2, label: "To collect", value: String(c.collect), warn: c.collect > 0 },
    { href: "/admin/lab", icon: ClipboardList, label: "Results pending", value: String(c.pending), warn: c.pending > 0 },
    { href: "/admin/lab", icon: FileCheck2, label: "Ready to release", value: String(c.publish), warn: c.publish > 0 },
    // Money and stock are Operations: doctors and admins only.
    ...(role === "staff"
      ? []
      : [
          { href: "/admin/lab/daybook", icon: Wallet, label: "Collected", value: rupees(c.collected), warn: false },
          { href: "/admin/lab/inventory", icon: Boxes, label: "Stock alerts", value: String(c.stock), warn: c.stock > 0 },
        ]),
  ];
  return (
    <Card padded={false} className="overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-line px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
        <h2 className="text-[0.9375rem] font-semibold text-fg">Nova Lab</h2>
        <div className="flex items-center gap-3">
          <Segmented<Period>
            label="Period"
            value={period}
            onChange={setPeriod}
            options={[
              { value: "today", label: "Today" },
              { value: "month", label: "This month" },
            ]}
          />
          {role !== "staff" ? (
            <Link href="/admin/lab/insights" className="hidden items-center gap-1 text-sm font-medium text-accent hover:underline sm:inline-flex">
              Analytics <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          ) : null}
        </div>
      </div>
      <dl className="grid grid-cols-2 divide-line border-b border-line sm:grid-cols-4 sm:divide-x">
        {volume.map((v) => (
          <div key={v.label} className="px-5 py-4">
            <dt className="text-xs text-fg-subtle">{v.label}</dt>
            <dd className="mt-0.5 text-2xl font-semibold tabular text-fg">{v.value.toLocaleString("en-IN")}</dd>
          </div>
        ))}
      </dl>
      <ul className={`grid grid-cols-2 sm:grid-cols-3 ${queues.length > 3 ? "xl:grid-cols-5" : ""}`}>
        {queues.map(({ href, icon: Icon, label, value, warn }) => (
          <li key={label}>
            <Link href={href} className="flex h-full flex-col gap-1 px-5 py-3.5 transition-colors hover:bg-surface-muted">
              <span className="flex items-center gap-1.5 text-xs text-fg-subtle">
                <Icon className="size-3.5" aria-hidden="true" />
                {label}
              </span>
              <span className={`text-lg font-semibold tabular ${warn ? "text-warning" : "text-fg"}`}>{value}</span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}
