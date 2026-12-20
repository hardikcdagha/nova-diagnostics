"use client";

import { useState } from "react";
import { Pencil } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * The lab number at the top of New order and Edit order. Click it to change
 * the digits; nothing is saved until the order is. The letters in front stay.
 */
export function LabNoBox({
  labNo,
  chosen,
  problem,
  locked,
  onChange,
}: {
  /** The number the order has, or would get. */
  labNo: string;
  /** Another number staff typed, or null. */
  chosen: string | null;
  problem: string;
  /** Why it can't be changed, if it can't. */
  locked?: string;
  onChange: (labNo: string | null) => void;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  // What to go back to on Escape.
  const [before, setBefore] = useState<string | null>(null);
  const [, start, digits] = labNo.match(/^(.*-)(\d+)$/) ?? [null, "", ""];
  const look = "font-mono text-lg font-semibold tracking-tight text-fg";

  // Passed on with every key, so saving straight from this box (Ctrl+Enter) uses what is in it.
  const type = (text: string) => {
    setTyped(text);
    const next = text ? start + String(Number(text)).padStart(digits.length, "0") : labNo;
    onChange(next === labNo ? null : next);
  };

  return (
    <div className="mt-2">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
        <span className="text-sm text-fg-muted">Lab number</span>
        {locked || !digits ? (
          <span className={look}>{labNo}</span>
        ) : typed === null ? (
          <button
            id="rg-labno"
            type="button"
            onClick={() => {
              setBefore(chosen);
              setTyped((chosen ?? labNo).slice(start.length));
            }}
            title="Click to change the lab number"
            aria-label={`Lab number ${chosen ?? labNo}. Change it`}
            className={cn(look, "inline-flex h-9 cursor-text items-center gap-2 rounded-md border bg-surface px-2.5 shadow-xs hover:border-line-strong focus-visible:border-focus focus-visible:shadow-focus focus-visible:outline-none", problem ? "border-danger" : chosen ? "border-accent" : "border-line-input")}
          >
            {chosen ?? labNo}
            <Pencil className="size-3.5 text-fg-subtle" aria-hidden="true" />
          </button>
        ) : (
          <span className={cn(look, "inline-flex h-9 items-center rounded-md border border-focus bg-surface px-2.5 shadow-focus")}>
            <span aria-hidden="true">{start}</span>
            <input
              id="rg-labno"
              autoFocus
              onFocus={(e) => e.target.select()}
              inputMode="numeric"
              autoComplete="off"
              aria-label={`Lab number, after ${start}`}
              value={typed}
              style={{ width: `${digits.length + 0.5}ch` }}
              className="bg-transparent outline-none"
              onChange={(e) => {
                // Digits only (a whole number pasted in works too); one too many is ignored.
                const next = e.target.value.toUpperCase().replace(start, "").replace(/\D/g, "");
                if (next.length <= digits.length) type(next);
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  onChange(before);
                  setTyped(null);
                }
              }}
              onBlur={() => setTyped(null)}
            />
          </span>
        )}
        {chosen && typed === null ? (
          <button type="button" onClick={() => onChange(null)} className="text-sm text-accent hover:underline">
            Use {labNo}
          </button>
        ) : null}
      </div>
      {problem && typed === null ? (
        <p role="alert" className="mt-1 text-xs font-medium text-danger">
          {problem}
        </p>
      ) : locked ? (
        <p className="mt-1 text-xs text-fg-subtle">{locked}</p>
      ) : null}
    </div>
  );
}
