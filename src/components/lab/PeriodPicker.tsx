"use client";

import { CalendarDays } from "lucide-react";
import { Segmented } from "@/components/ds";
import { formatDateOnly, istDay, lastDayOfMonth } from "@/lib/format";

type Dates = { from: string; to: string };
type Mode = "day" | "range" | "month";
export type Period = Dates & { mode: Mode };

export function initialPeriod(mode: Mode): Period {
  const today = istDay();
  return { mode, from: mode === "month" ? today.slice(0, 7) + "-01" : today, to: today };
}

export function DateField({ label, value, onChange, month = false, max = istDay() }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  month?: boolean;
  max?: string;
}) {
  const display = month && value ? formatDateOnly(value + "-01", { month: "long", year: "numeric" }) : formatDateOnly(value);
  return (
    <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-fg-muted">
      {label}
      <span className="relative flex h-11 items-center rounded-md border border-line-input bg-surface shadow-xs focus-within:border-focus focus-within:shadow-focus">
        <input
          className="peer h-full w-full min-w-0 cursor-pointer rounded-md px-2 text-sm text-fg opacity-0 outline-none focus-visible:opacity-100"
          type={month ? "month" : "date"}
          aria-label={label}
          value={value}
          max={month ? max.slice(0, 7) : max}
          onClick={(event) => {
            // Native calendar, with keyboard entry and the browser's fallback still available.
            try { event.currentTarget.showPicker?.(); } catch { /* Embedded browser. */ }
          }}
          onChange={(event) => {
            const next = event.currentTarget.value;
            if (next && event.currentTarget.validity.valid) onChange(next);
          }}
        />
        <span aria-hidden="true" className="pointer-events-none absolute inset-x-2 flex items-center justify-between gap-1 text-sm text-fg peer-focus-visible:hidden">
          {value ? display : "Select month"} <CalendarDays className="size-4 shrink-0 text-fg-subtle" />
        </span>
      </span>
    </label>
  );
}

export function DatePair({ dates, onChange, max }: { dates: Dates; onChange: (dates: Dates) => void; max?: string }) {
  return (
    <div className="grid w-full min-w-0 max-w-[21rem] grid-cols-2 gap-2">
      <DateField label="From" value={dates.from} max={max} onChange={(from) => onChange({ from, to: from > dates.to ? from : dates.to })} />
      <DateField label="To" value={dates.to} max={max} onChange={(to) => onChange({ from: to < dates.from ? to : dates.from, to })} />
    </div>
  );
}

export function PeriodPicker({ value, onChange }: { value: Period; onChange: (period: Period) => void }) {
  const selectMonth = (month: string) => {
    const end = lastDayOfMonth(month);
    const today = istDay();
    onChange({ mode: "month", from: month + "-01", to: end > today ? today : end });
  };
  return (
    <div className="flex flex-wrap items-end gap-3">
      <Segmented<Mode> label="Period" value={value.mode} options={[
        { value: "day", label: "Daily" }, { value: "range", label: "Date range" }, { value: "month", label: "Monthly" },
      ]} onChange={(mode) => {
        if (mode === "month") selectMonth(value.to.slice(0, 7));
        else onChange({ mode, from: mode === "day" ? value.to : value.from, to: value.to });
      }} />
      {value.mode === "range" ? (
        <DatePair dates={value} onChange={(range) => onChange({ ...range, mode: "range" })} />
      ) : (
        <div className="w-44">
          {value.mode === "day"
            ? <DateField label="Date" value={value.from} onChange={(date) => onChange({ mode: "day", from: date, to: date })} />
            : <DateField label="Month" value={value.from.slice(0, 7)} month onChange={selectMonth} />}
        </div>
      )}
    </div>
  );
}
