"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { PatientResult, TrendPoint } from "@/lib/patientResults";
import { flagWord, shortDate } from "@/lib/patientResults";
import { cn } from "@/lib/utils";

const fmt = (n: number, d = 1) => n.toLocaleString("en-IN", { maximumFractionDigits: d });

/* ---------- Range bar ---------- */

/**
 * Where a value sits against its normal range. The normal band is shaded, the
 * value is a dot; the word ("Normal", "High") is always shown next to it, so
 * colour is never the only signal.
 */
export function RangeBar({ value, low, high, flag, className }: { value: number; low: number | null; high: number | null; flag: PatientResult["flag"]; className?: string }) {
  if (low == null && high == null) return null;
  let min: number;
  let max: number;
  if (low != null && high != null) {
    const span = Math.max(high - low, Math.abs(high) * 0.1, 1e-6);
    // Stretch to include a value far outside the range, so the dot never pins to the edge.
    min = Math.min(low - span * 0.6, value - span * 0.15);
    max = Math.max(high + span * 0.6, value + span * 0.15);
  } else if (high != null) {
    min = Math.min(0, value);
    max = Math.max(high * 1.6, value * 1.1) || 1;
  } else {
    min = (low as number) * 0.4;
    max = Math.max((low as number) * 2, value * 1.1);
  }
  const pos = (n: number) => Math.min(100, Math.max(0, ((n - min) / (max - min)) * 100));
  const bandStart = low != null ? pos(low) : 0;
  const bandEnd = high != null ? pos(high) : 100;
  const out = value < min || value > max;
  const tone = flag === "LL" || flag === "HH" ? "bg-danger" : flag ? "bg-warning" : "bg-ink-900";
  return (
    <div className={cn("relative h-5 w-full", className)} aria-hidden="true">
      <div className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-surface-muted" />
      <div className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-success/35" style={{ left: `${bandStart}%`, width: `${Math.max(bandEnd - bandStart, 1)}%` }} />
      <div
        className={cn("absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-surface", tone, out && "size-3")}
        style={{ left: `${pos(value)}%` }}
      />
    </div>
  );
}

/* ---------- Sparkline ---------- */

export function Sparkline({ points, className }: { points: TrendPoint[]; className?: string }) {
  if (points.length < 2) return null;
  const vals = points.map((p) => p.value);
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  const span = hi - lo || 1;
  const W = 72;
  const H = 22;
  const xy = points.map((p, i) => [2 + (i / (points.length - 1)) * (W - 4), H - 3 - ((p.value - lo) / span) * (H - 6)] as const);
  const last = xy[xy.length - 1];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={cn("h-[22px] w-[72px]", className)} aria-hidden="true">
      <polyline points={xy.map(([x, y]) => `${x},${y}`).join(" ")} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" strokeLinecap="round" className="text-accent" />
      <circle cx={last[0]} cy={last[1]} r="2.5" className="fill-accent" />
    </svg>
  );
}

/* ---------- Trend chart ---------- */

/**
 * One measure over time: a single accent line with 8px markers, the normal
 * range shaded behind it, one y-axis, hover for exact values, and a table view.
 */
export function TrendChart({ points, unit, decimals = 1 }: { points: TrendPoint[]; unit: string | null; decimals?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const plot = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(360);
  const hasPoints = points.length > 0;
  useEffect(() => {
    if (!plot.current) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width) setWidth(Math.round(entry.contentRect.width));
    });
    observer.observe(plot.current);
    return () => observer.disconnect();
  }, [hasPoints]);

  const geo = useMemo(() => {
    if (!points.length) return null;
    const W = Math.max(240, width);
    const H = 240;
    const pad = { l: 48, r: 34, t: 16, b: 34 };
    const lows = points.map((p) => p.low).filter((n): n is number => n != null);
    const highs = points.map((p) => p.high).filter((n): n is number => n != null);
    const vals = points.map((p) => p.value);
    let lo = Math.min(...vals, ...lows);
    let hi = Math.max(...vals, ...highs);
    const span = hi - lo || Math.abs(hi) || 1;
    lo -= span * 0.1;
    hi += span * 0.1;
    if (Math.min(...vals) >= 0 && lo < 0) lo = 0;
    // Round axis numbers: steps of 1, 2, 2.5 or 5 times a power of ten.
    const raw = (hi - lo) / 4;
    const mag = 10 ** Math.floor(Math.log10(raw));
    const stepSize = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((st) => st >= raw) ?? raw;
    lo = Math.floor(lo / stepSize) * stepSize;
    hi = Math.ceil(hi / stepSize) * stepSize;
    const x = (i: number) => (points.length === 1 ? (pad.l + W - pad.r) / 2 : pad.l + (i / (points.length - 1)) * (W - pad.l - pad.r));
    const y = (v: number) => pad.t + (1 - (v - lo) / (hi - lo)) * (H - pad.t - pad.b);
    const count = Math.round((hi - lo) / stepSize);
    const ticks = Array.from({ length: count + 1 }, (_, i) => lo + stepSize * i);
    const band = points.length ? { low: points[points.length - 1].low, high: points[points.length - 1].high } : { low: null, high: null };
    // Keep fractional tick marks distinct, even for integer measurements.
    const precision = Math.max(decimals, 1 - Math.floor(Math.log10(stepSize)));
    const labels = ticks.map(t => fmt(t, precision));
    pad.l = Math.max(pad.l, ...labels.map(label => 12 + label.length * 8));
    const plotWidth = W - pad.l - pad.r;
    const last = points.length - 1;
    const intervals = Math.min(last, Math.max(1, Math.floor(plotWidth / 72)));
    const dates = new Set(Array.from({ length: intervals + 1 }, (_, i) => Math.round(i * last / (intervals || 1))));
    const hitWidth = Math.min(44, plotWidth / (last || 1));
    return { W, H, pad, x, y, ticks, band, labels, dates, hitWidth };
  }, [points, width, decimals]);

  if (!geo) return null;
  const { W, H, pad, x, y, ticks, band, labels, dates, hitWidth } = geo;
  const path = points.map((p, i) => `${i ? "L" : "M"}${x(i)},${y(p.value)}`).join(" ");
  const hp = hover != null ? points[hover] : null;

  return (
    <div>
      <div ref={plot}>
        <p className="min-h-12 wrap-anywhere text-sm text-fg-muted" aria-live="polite">
          {hp ? (
            <>{shortDate(hp.date)} · <strong className="text-fg">{fmt(hp.value, decimals)} {unit}</strong> · {flagWord(hp.flag)}</>
          ) : "Select a point to see the date and value."}
        </p>
        <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="group" aria-label="Trend by report date" onPointerLeave={event => { if (event.pointerType === "mouse") setHover(null); }}>
          {ticks.map((t, index) => (
            <g key={t}>
              <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} className="stroke-line" strokeWidth="1" />
              <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" className="fill-fg-subtle text-xs">
                {labels[index]}
              </text>
            </g>
          ))}
          {band.low != null || band.high != null ? (
            <rect
              x={pad.l}
              width={W - pad.l - pad.r}
              y={y(band.high ?? ticks[ticks.length - 1])}
              height={Math.max(0, y(band.low ?? ticks[0]) - y(band.high ?? ticks[ticks.length - 1]))}
              className="fill-success/15"
            />
          ) : null}
          <path d={path} fill="none" className="stroke-accent" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
          {points.map((p, i) => (
            <g key={`${p.date}-${i}`}>
              {hover === i && <circle cx={x(i)} cy={y(p.value)} r={11} fill="none" className="stroke-fg" strokeWidth="2" />}
              <circle cx={x(i)} cy={y(p.value)} r={hover === i ? 8 : Math.min(6, Math.max(2, hitWidth / 3))} className={cn("stroke-surface", p.flag ? (p.flag === "LL" || p.flag === "HH" ? "fill-danger" : "fill-warning") : "fill-accent")} strokeWidth="2" />
              {dates.has(i) && (
                <text x={x(i)} y={H - 10} textAnchor="middle" className="fill-fg-subtle text-xs">
                  {new Date(p.date).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" })}
                </text>
              )}
            </g>
          ))}
          {points.map((p, i) => (
            <rect key={i} x={x(i) - hitWidth / 2} y={pad.t} width={hitWidth} height={H - pad.t - pad.b}
              fill="transparent" tabIndex={0} role="img" className="focus-visible:outline-none"
              onPointerEnter={() => setHover(i)} onPointerDown={() => setHover(i)}
              onFocus={() => setHover(i)} onBlur={() => setHover(null)}
              aria-label={`${shortDate(p.date)}: ${fmt(p.value, decimals)} ${unit ?? ""}, ${flagWord(p.flag)}`} />
          ))}
        </svg>
      </div>
      <p className="mt-1 flex items-center gap-2 text-xs text-fg-subtle">
        <span className="inline-block h-2.5 w-4 rounded-sm bg-success/25" aria-hidden="true" /> Normal range
      </p>
      <details className="mt-2 text-sm">
        <summary className="cursor-pointer text-fg-subtle">Show as table</summary>
        <table className="mt-2 w-full wrap-anywhere text-left">
          <thead>
            <tr className="text-xs text-fg-subtle">
              <th className="py-1 font-medium">Date</th>
              <th className="py-1 text-right font-medium">Value</th>
              <th className="py-1 text-right font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {[...points].reverse().map((p, i) => (
              <tr key={i} className="border-t border-line">
                <td className="py-1.5">{shortDate(p.date)}</td>
                <td className="py-1.5 text-right tabular">
                  {fmt(p.value, decimals)} {unit}
                </td>
                <td className="py-1.5 text-right">{flagWord(p.flag)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
