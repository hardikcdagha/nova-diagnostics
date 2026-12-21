import type { ReactNode } from "react";
import { FileText } from "lucide-react";
import { formatDateOnly } from "@/lib/format";
import { displayName } from "@/lib/names";

/** Report summary card used on report links and report lookups. */
export function ReportCard({
  title,
  patientName,
  testName,
  reportNumber,
  reportDate,
  children,
}: {
  title: string;
  patientName: string;
  testName: string;
  reportNumber: string;
  reportDate: string;
  children: ReactNode;
}) {
  return (
    <article className="overflow-hidden rounded-lg border border-line bg-surface shadow-sm">
      <div className="flex items-center gap-4 border-b border-line px-6 py-5">
        <span className="grid size-12 shrink-0 place-items-center rounded-md bg-teal-50 text-accent">
          <FileText className="size-6" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-accent">Nova Diagnostics</p>
          <h1 className="mt-1 font-display font-medium text-fg" style={{ fontSize: "clamp(1.5rem, 5vw, 2rem)", lineHeight: 1.15 }}>{title}</h1>
        </div>
      </div>
      <dl className="divide-y divide-line px-6">
        {[
          ["Patient", displayName(patientName)],
          ["Test", testName],
          ["Report date", formatDateOnly(reportDate, { day: "numeric", month: "long", year: "numeric" })],
          ["Report no.", reportNumber],
        ].map(([label, value]) => (
          <div key={label} className="flex justify-between gap-6 py-3 text-sm">
            <dt className="text-fg-subtle">{label}</dt>
            <dd style={{ overflowWrap: "anywhere" }} className={label === "Report no." ? "text-right font-mono text-xs text-fg-muted" : "text-right font-medium text-fg"}>{value}</dd>
          </div>
        ))}
      </dl>
      <div className="border-t border-line bg-surface-muted/50 px-6 py-5">{children}</div>
    </article>
  );
}
