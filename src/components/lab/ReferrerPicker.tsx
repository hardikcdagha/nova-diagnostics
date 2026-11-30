"use client";

/**
 * Referred by: Walk-in / No referrer by default, or a referring doctor from
 * the list. Type to search; a name that isn't listed can be added as a new
 * referring doctor in one step.
 */

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, ChevronsUpDown, Plus, Search, Stethoscope, UserRound } from "lucide-react";
import type { LabDoctor } from "@/lib/lab/types";
import { doctorName } from "@/lib/lab/people";

export const WALK_IN = "Walk-in / No referrer";

type Option = { kind: "walkin" } | { kind: "doctor"; doctor: LabDoctor } | { kind: "add"; name: string };

export function ReferrerPicker({
  id,
  doctors,
  value,
  onChange,
  onAdd,
}: {
  id: string;
  doctors: LabDoctor[];
  /** The doctor's name, or "" for walk-in. */
  value: string;
  onChange: (name: string) => void;
  onAdd: (name: string) => Promise<LabDoctor | null>;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const [adding, setAdding] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const listId = useId();

  const current = doctors.find((d) => d.name.toLowerCase() === value.trim().toLowerCase()) ?? null;

  const options = useMemo<Option[]>(() => {
    const s = q.trim().toLowerCase().replace(/^dr\.?\s*/, "");
    const list = doctors
      .filter((d) => d.is_active)
      .filter((d) => !s || [d.name, d.qualification, d.clinic].some((x) => x?.toLowerCase().replace(/^dr\.?\s*/, "").includes(s)))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((doctor) => ({ kind: "doctor" as const, doctor }));
    const out: Option[] = [];
    if (!s || WALK_IN.toLowerCase().includes(s) || "self".includes(s)) out.push({ kind: "walkin" });
    out.push(...list);
    // Offer to add what's typed as a new doctor unless a listed doctor already has exactly that name.
    // When nobody matches it is the only choice, so Enter adds it.
    const typed = doctorName(q);
    if (typed.length > 4 && !doctors.some((d) => d.name.toLowerCase() === typed.toLowerCase())) out.push({ kind: "add", name: typed });
    return out;
  }, [doctors, q]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    search.current?.focus();
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const choose = async (o: Option) => {
    if (o.kind === "walkin") onChange("");
    else if (o.kind === "doctor") onChange(o.doctor.name);
    else {
      setAdding(true);
      const d = await onAdd(doctorName(o.name));
      setAdding(false);
      if (!d) return;
      onChange(d.name);
    }
    setOpen(false);
    setQ("");
    document.getElementById(id)?.focus();
  };

  const isSelected = (o: Option) => (o.kind === "walkin" ? !value.trim() : o.kind === "doctor" ? current?.id === o.doctor.id : false);

  return (
    <div ref={wrap} className="relative">
      <button
        id={id}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          setOpen((v) => !v);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || (e.key.length === 1 && /\w/.test(e.key))) {
            e.preventDefault();
            setOpen(true);
            if (e.key.length === 1) setQ(e.key);
          }
        }}
        className="flex h-10 w-full items-center gap-2.5 rounded-md border border-line-input bg-surface px-3 text-left text-sm text-fg shadow-xs outline-none transition-[border-color,box-shadow] hover:border-line-strong focus-visible:border-focus focus-visible:shadow-focus"
      >
        {value.trim() ? <Stethoscope className="size-4 shrink-0 text-accent" aria-hidden="true" /> : <UserRound className="size-4 shrink-0 text-fg-subtle" aria-hidden="true" />}
        <span className="min-w-0 flex-1 truncate">
          {value.trim() ? (
            <>
              <span className="font-medium">{current?.name ?? value}</span>
              {current?.clinic ? <span className="text-fg-subtle"> · {current.clinic}</span> : null}
            </>
          ) : (
            <span className="text-fg-muted">{WALK_IN}</span>
          )}
        </span>
        <ChevronsUpDown className="size-4 shrink-0 text-fg-subtle" aria-hidden="true" />
      </button>

      {open ? (
        <div className="absolute inset-x-0 top-full z-30 mt-1 overflow-hidden rounded-lg border border-line bg-surface shadow-lg sm:min-w-[22rem]">
          <div className="relative border-b border-line">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" aria-hidden="true" />
            <input
              ref={search}
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setActive(0);
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setActive((i) => Math.min(i + 1, options.length - 1));
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setActive((i) => Math.max(i - 1, 0));
                } else if (e.key === "Enter") {
                  e.preventDefault();
                  const o = options[active];
                  if (o) void choose(o);
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  setOpen(false);
                  document.getElementById(id)?.focus();
                } else if (e.key === "Tab") {
                  setOpen(false);
                }
              }}
              role="combobox"
              aria-expanded
              aria-controls={listId}
              aria-activedescendant={options[active] ? `${listId}-${active}` : undefined}
              aria-label="Search referring doctors"
              placeholder="Search doctor, clinic or area"
              className="h-10 w-full bg-transparent pl-9 pr-3 text-sm text-fg outline-none placeholder:text-fg-subtle"
            />
          </div>
          <ul id={listId} role="listbox" aria-label="Referred by" className="max-h-72 overflow-y-auto p-1">
            {options.map((o, i) => {
              const sel = isSelected(o);
              return (
                <li
                  key={o.kind === "doctor" ? o.doctor.id : o.kind}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={sel}
                  onMouseEnter={() => setActive(i)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => void choose(o)}
                  className={`flex cursor-pointer items-center gap-3 rounded-md px-2.5 py-2 text-sm ${active === i ? "bg-surface-muted" : ""} ${o.kind === "walkin" ? "mb-1" : ""}`}
                >
                  <span className={`grid size-8 shrink-0 place-items-center rounded-full ${o.kind === "add" ? "bg-primary text-fg-inverse" : o.kind === "walkin" ? "bg-surface-muted text-fg-subtle" : "bg-teal-50 text-accent"}`}>
                    {o.kind === "add" ? <Plus className="size-4" /> : o.kind === "walkin" ? <UserRound className="size-4" /> : <Stethoscope className="size-4" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    {o.kind === "walkin" ? (
                      <>
                        <span className="block font-medium text-fg">{WALK_IN}</span>
                        <span className="block text-xs text-fg-subtle">Patient came on their own</span>
                      </>
                    ) : o.kind === "doctor" ? (
                      <>
                        <span className="block truncate font-medium text-fg">{o.doctor.name}</span>
                        <span className="block truncate text-xs text-fg-subtle">{[o.doctor.qualification, o.doctor.clinic].filter(Boolean).join(" · ") || "Referring doctor"}</span>
                      </>
                    ) : (
                      <>
                        <span className="block truncate font-medium text-fg">{adding ? "Adding…" : `Add “${o.name}”`}</span>
                        <span className="block text-xs text-fg-subtle">Saves them to the referring doctors list</span>
                      </>
                    )}
                  </span>
                  {sel ? <Check className="size-4 shrink-0 text-accent" aria-hidden="true" /> : null}
                </li>
              );
            })}
            {!options.length ? <li className="px-3 py-4 text-sm text-fg-subtle">No doctor matches.</li> : null}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
