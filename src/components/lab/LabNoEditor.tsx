"use client";

import { useRef, useState } from "react";
import { Pencil } from "lucide-react";
import { useFeedback } from "@/components/ds";
import { changeLabNo } from "@/lib/lab/api";
import { cn } from "@/lib/utils";

/** How far a lab number can be moved. The database (lab_change_lab_no) checks this and everything else again. */
const REACH = 10;

/**
 * The order's lab number as the page heading. Click it to change its digits;
 * only Enter saves, Escape or clicking away puts it back. The letters (or
 * date) in front and the number of digits can't change.
 */
export function LabNoEditor({ visitId, labNo, locked, onChanged }: { visitId: string; labNo: string; locked: boolean; onChanged: (labNo: string) => void }) {
  const { toast } = useFeedback();
  const [typed, setTyped] = useState<string | null>(null);
  const [problem, setProblem] = useState("");
  const [saving, setSaving] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [, start, digits] = labNo.match(/^(.*-)(\d+)$/) ?? [null, "", ""];

  const close = (refocus = false) => {
    setTyped(null);
    setProblem("");
    if (refocus) window.setTimeout(() => button.current?.focus(), 0);
  };

  // Says why, and selects the digits so the next number can be typed straight over them.
  const refuse = (why: string) => {
    setProblem(why);
    input.current?.select();
  };

  const save = async () => {
    if (saving || typed === null) return;
    if (!typed) return refuse("Type a number.");
    const next = start + typed.padStart(digits.length, "0");
    if (next === labNo) return close(true);
    if (Number(typed) < 1) return refuse("The number has to be 1 or more.");
    if (Math.abs(Number(typed) - Number(digits)) > REACH) return refuse(`Choose a number within ${REACH} of ${labNo}.`);
    setSaving(true);
    try {
      const saved = await changeLabNo(visitId, next);
      onChanged(saved);
      close(true);
      toast({ tone: "success", title: `Lab number changed to ${saved}`, description: "If labels or the bill were already printed, print them again." });
    } catch (e) {
      refuse(e instanceof Error ? e.message : "The lab number couldn't be changed.");
    } finally {
      setSaving(false);
    }
  };

  const heading = "font-mono text-2xl font-semibold tracking-tight text-fg";

  if (locked || !digits) {
    return <h1 className={heading}>{labNo}</h1>;
  }

  if (typed === null) {
    return (
      <h1 className={heading}>
        <button
          ref={button}
          type="button"
          onClick={() => setTyped(digits)}
          title="Click to change the lab number"
          aria-label={`${labNo}. Change the lab number`}
          className="group -mx-1.5 inline-flex cursor-text items-center gap-2 rounded-md px-1.5 hover:bg-surface hover:shadow-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          {labNo}
          <Pencil className="size-4 text-fg-subtle opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" aria-hidden="true" />
        </button>
      </h1>
    );
  }

  return (
    <div className="flex flex-col gap-1">
      <h1 className="sr-only">{labNo}</h1>
      <div className={cn(heading, "-mx-1.5 flex w-fit items-center rounded-md border bg-surface px-1.5", problem ? "border-danger" : "border-focus shadow-focus")}>
        <span aria-hidden="true">{start}</span>
        <input
          id="visit-lab-no"
          ref={input}
          autoFocus
          onFocus={(e) => e.target.select()}
          inputMode="numeric"
          autoComplete="off"
          aria-label={`Lab number, after ${start}`}
          aria-invalid={problem ? true : undefined}
          aria-describedby="visit-lab-no-hint"
          value={typed}
          readOnly={saving}
          style={{ width: `${digits.length + 0.5}ch` }}
          className="bg-transparent outline-none"
          onChange={(e) => {
            // Digits only (a whole number pasted in works too); one too many is ignored.
            const next = e.target.value.toUpperCase().replace(start, "").replace(/\D/g, "");
            if (next.length > digits.length) return;
            setTyped(next);
            setProblem("");
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void save();
            } else if (e.key === "Escape") {
              e.preventDefault();
              close(true);
            }
          }}
          onBlur={() => {
            if (!saving) close();
          }}
        />
      </div>
      <p id="visit-lab-no-hint" role={problem ? "alert" : undefined} className={cn("text-xs", problem ? "text-danger" : "text-fg-subtle")}>
        {problem || (saving ? "Saving…" : "Press Enter to save, Esc to cancel.")}
      </p>
    </div>
  );
}
