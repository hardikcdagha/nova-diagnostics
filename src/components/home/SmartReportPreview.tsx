import { CheckCircle2, LineChart, Link2, ShieldCheck, TriangleAlert, Users } from "lucide-react";
import { RangeBar, Sparkline } from "@/components/patient/ResultVisuals";
import type { TrendPoint } from "@/lib/patientResults";

/** Four facts the lab can stand behind, shown under the hero. */
export function WhyNova() {
  const items = [
    { icon: ShieldCheck, title: "Checked by a pathologist", text: "Every report is verified and signed before it's released." },
    { icon: LineChart, title: "Results you can follow", text: "Each value shown against its normal range, and how it's changed." },
    { icon: Link2, title: "Private by design", text: "A secure link only you get. The lab can withdraw one shared by mistake." },
    { icon: Users, title: "Book for the family", text: "Save parents and children once, then book for them in one tap." },
  ];
  return (
    <ul className="grid gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
      {items.map(({ icon: Icon, title, text }) => (
        <li key={title} className="flex gap-3 bg-surface p-5">
          <Icon className="mt-0.5 size-5 shrink-0 text-accent" aria-hidden="true" />
          <div>
            <p className="font-semibold text-fg">{title}</p>
            <p className="mt-1 text-sm leading-6 text-fg-muted">{text}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}

const pts = (vals: number[]): TrendPoint[] => vals.map((v, i) => ({ date: `2026-0${i + 3}-10`, value: v, flag: null, low: null, high: null, lab_no: "" }));

/** An illustrative smart report, so patients know what they'll get. Example values only. */
export function SmartReportPreview() {
  const rows = [
    { name: "Haemoglobin", value: "13.8", unit: "g/dL", v: 13.8, low: 13, high: 17, flag: null, word: "Normal", trend: pts([13.1, 13.4, 13.8]) },
    { name: "Glucose, fasting", value: "108", unit: "mg/dL", v: 108, low: 70, high: 100, flag: "H" as const, word: "High", trend: pts([96, 102, 108]) },
    { name: "TSH", value: "2.4", unit: "µIU/mL", v: 2.4, low: 0.4, high: 4.5, flag: null, word: "Normal", trend: pts([2.9, 2.6, 2.4]) },
  ];
  return (
    <figure className="relative">
      <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-lg">
        <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
          <div>
            <p className="text-sm font-semibold text-fg">Health check · your results</p>
            <p className="text-xs text-fg-subtle">Verified by the pathologist</p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-warning-soft px-2.5 py-1 text-xs font-medium text-warning">
            <TriangleAlert className="size-3.5" aria-hidden="true" /> 1 to discuss
          </span>
        </div>
        <ul className="divide-y divide-line">
          {rows.map((r) => (
            <li key={r.name} className="grid grid-cols-[1fr_auto] items-center gap-3 px-5 py-3.5">
              <div className="min-w-0">
                <p className="text-sm font-medium text-fg">{r.name}</p>
                <p className="mt-0.5 flex items-baseline gap-1.5">
                  <span className={`tabular ${r.flag ? "font-bold" : "font-semibold"} text-fg`}>{r.value}</span>
                  <span className="text-xs text-fg-subtle">{r.unit}</span>
                  <span className={`text-xs font-medium ${r.flag ? "text-warning" : "text-success"}`}>{r.word}</span>
                </p>
                <RangeBar value={r.v} low={r.low} high={r.high} flag={r.flag} className="mt-1 max-w-[13rem]" />
              </div>
              <Sparkline points={r.trend} />
            </li>
          ))}
        </ul>
        <div className="flex items-center gap-2 border-t border-line bg-canvas px-5 py-3 text-xs text-fg-muted">
          <CheckCircle2 className="size-4 text-success" aria-hidden="true" /> 2 of 3 within the normal range · PDF on the same page
        </div>
      </div>
      <figcaption className="mt-2 text-center text-xs text-fg-subtle">Example for illustration. Your report shows your own results and ranges.</figcaption>
    </figure>
  );
}
