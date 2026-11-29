"use client";

/**
 * Top-bar New order: find the patient first. Typing a name or mobile shows
 * matching patients (from earlier visits and patient accounts); picking one
 * opens the order form with their details filled in, otherwise a new patient
 * is started with what was typed.
 */

import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Search, UserPlus, X } from "lucide-react";
import { formatAge } from "@/lib/lab/logic";
import { staffSupabase as db } from "@/lib/supabase/staffClient";

type Hit = {
  key: string;
  name: string;
  detail: string;
  mobile: string | null;
  last: string | null;
  visits: number;
  href: string;
};

type VisitRow = {
  id: string;
  patient_id: string | null;
  patient_name: string;
  age_years: number | null;
  age_months: number | null;
  age_days: number | null;
  sex: string;
  mobile: string | null;
  visit_date: string;
};
type AccountRow = { id: string; full_name: string; age: number | null; gender: string | null; mobile: string | null };

const shortDate = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export function NewOrderButton({ className }: { className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={className} aria-haspopup="dialog">
        New order
      </button>
      {open ? <NewOrderDialog onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function NewOrderDialog({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const ref = useRef<HTMLDialogElement>(null);
  const listId = useId();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [active, setActive] = useState(0);
  const [error, setError] = useState("");

  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    // showModal focuses the first button; staff should be able to type straight away.
    document.getElementById("new-order-search")?.focus();
  }, []);

  const term = q.trim();
  const digits = term.replace(/\D/g, "");
  const looksLikeMobile = digits.length >= 4 && digits.length >= term.replace(/\s/g, "").length - 3;

  useEffect(() => {
    const s = term.replace(/[,()"\\%*:]/g, " ").trim();
    if (s.length < 2) {
      void Promise.resolve().then(() => {
        setHits(null);
        setError("");
      });
      return;
    }
    let stale = false;
    const t = window.setTimeout(async () => {
      const mob = s.replace(/\D/g, "");
      const filter = looksLikeMobile ? `mobile.ilike.%${mob}%` : `patient_name.ilike.%${s}%`;
      const [visits, accounts] = await Promise.all([
        db.from("lab_visits").select("id, patient_id, patient_name, age_years, age_months, age_days, sex, mobile, visit_date").neq("status", "cancelled").or(filter).order("created_at", { ascending: false }).limit(200),
        db.from("patients").select("id, full_name, age, gender, mobile").or(looksLikeMobile ? `mobile.ilike.%${mob}%` : `full_name.ilike.%${s}%`).limit(10),
      ]);
      if (stale) return;
      if (visits.error) {
        setError("Couldn't search patients. Check the connection and try again.");
        setHits([]);
        return;
      }
      setError("");
      // One row per person: their latest visit carries their details into the order.
      const people = new Map<string, Hit>();
      for (const v of (visits.data ?? []) as VisitRow[]) {
        const key = v.patient_id ?? `${v.mobile ?? "-"}|${v.patient_name.trim().toLowerCase()}`;
        const seen = people.get(key);
        if (seen) {
          seen.visits += 1;
          continue;
        }
        people.set(key, {
          key,
          name: v.patient_name,
          detail: [formatAge(v.age_years, v.age_months, v.age_days), v.sex].filter(Boolean).join(" · "),
          mobile: v.mobile,
          last: v.visit_date,
          visits: 1,
          href: `/admin/lab/register/?from=${v.id}`,
        });
      }
      for (const a of (accounts.data ?? []) as AccountRow[]) {
        if (people.has(a.id) || [...people.values()].some((p) => p.mobile && p.mobile === a.mobile && p.name.toLowerCase() === a.full_name.toLowerCase())) continue;
        people.set(a.id, {
          key: a.id,
          name: a.full_name,
          detail: [a.age != null ? `${a.age} Y` : "", a.gender ?? ""].filter(Boolean).join(" · ") || "Patient account",
          mobile: a.mobile,
          last: null,
          visits: 0,
          href: `/admin/lab/register/?patient=${a.id}`,
        });
      }
      setHits([...people.values()].slice(0, 8));
      setActive(0);
    }, 220);
    return () => {
      stale = true;
      window.clearTimeout(t);
    };
  }, [term, looksLikeMobile]);

  const newHref = `/admin/lab/register/?${new URLSearchParams(looksLikeMobile ? { mobile: digits } : term ? { name: term } : {}).toString()}`;
  const options = [...(hits ?? []).map((h) => ({ key: h.key, href: h.href })), { key: "new", href: newHref }];

  const go = (href: string) => {
    onClose();
    router.push(href);
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby="new-order-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="m-auto mt-[12vh] w-[min(100%-2rem,36rem)] rounded-lg border border-line bg-surface p-0 text-fg shadow-lg backdrop:bg-ink-950/40 backdrop:backdrop-blur-[2px] open:animate-fade-in"
    >
      <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
        <h2 id="new-order-title" className="text-[0.9375rem] font-semibold text-fg">
          New order
        </h2>
        <button type="button" onClick={onClose} aria-label="Close" className="-m-1 rounded-sm p-1 text-fg-subtle hover:bg-surface-muted hover:text-fg">
          <X className="size-4" />
        </button>
      </div>
      <div className="p-5">
        <label htmlFor="new-order-search" className="text-sm font-medium text-fg">
          Who is the patient?
        </label>
        <div className="relative mt-2">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" aria-hidden="true" />
          <input
            id="new-order-search"
            autoComplete="off"
            role="combobox"
            aria-expanded={options.length > 0}
            aria-controls={listId}
            aria-activedescendant={`${listId}-${active}`}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActive((i) => Math.min(i + 1, options.length - 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActive((i) => Math.max(i - 1, 0));
              } else if (e.key === "Enter") {
                e.preventDefault();
                const o = options[Math.min(active, options.length - 1)];
                if (o) go(o.href);
              }
            }}
            placeholder="Type the name or mobile number"
            className="h-11 w-full rounded-md border border-line-input bg-canvas pl-10 pr-3 text-[0.9375rem] text-fg outline-none placeholder:text-fg-subtle focus:border-focus focus:bg-surface focus:shadow-focus"
          />
        </div>
        <p className="mt-2 text-xs text-fg-subtle" aria-live="polite">
          {term.length < 2
            ? "Existing patients appear as you type. Use ↑ ↓ and Enter to choose."
            : hits === null
              ? "Searching…"
              : hits.length
                ? `${hits.length} matching patient${hits.length === 1 ? "" : "s"}. Choose one to start their order with details filled in.`
                : "No patient found with that name or number."}
        </p>
        {error ? <p className="mt-2 text-sm text-danger">{error}</p> : null}

        <ul id={listId} role="listbox" aria-label="Patients" className="mt-3 flex max-h-[50vh] flex-col gap-1 overflow-y-auto">
          {(hits ?? []).map((h, i) => (
            <li key={h.key} id={`${listId}-${i}`} role="option" aria-selected={active === i}>
              <button
                type="button"
                onMouseEnter={() => setActive(i)}
                onClick={() => go(h.href)}
                className={`flex w-full items-center justify-between gap-3 rounded-md px-3 py-2.5 text-left ${active === i ? "bg-teal-50 ring-1 ring-teal-200" : "hover:bg-surface-muted"}`}
              >
                <span className="min-w-0">
                  <span className="block truncate font-medium text-fg">{h.name}</span>
                  <span className="block truncate text-xs text-fg-subtle">
                    {[h.detail, h.mobile].filter(Boolean).join(" · ")}
                  </span>
                </span>
                <span className="shrink-0 text-right text-xs text-fg-subtle">
                  {h.last ? (
                    <>
                      Last visit {shortDate(h.last)}
                      <span className="block">
                        {h.visits} visit{h.visits === 1 ? "" : "s"}
                      </span>
                    </>
                  ) : (
                    "Patient account"
                  )}
                </span>
              </button>
            </li>
          ))}
          <li id={`${listId}-${options.length - 1}`} role="option" aria-selected={active === options.length - 1}>
            <button
              type="button"
              onMouseEnter={() => setActive(options.length - 1)}
              onClick={() => go(newHref)}
              className={`flex w-full items-center gap-3 rounded-md border border-dashed px-3 py-2.5 text-left ${active === options.length - 1 ? "border-teal-300 bg-teal-50" : "border-line-strong hover:bg-surface-muted"}`}
            >
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary text-fg-inverse">
                <UserPlus className="size-4" aria-hidden="true" />
              </span>
              <span className="min-w-0">
                <span className="block truncate font-medium text-fg">{term ? `Create new patient “${term}”` : "Create a new patient"}</span>
                <span className="block text-xs text-fg-subtle">Opens the order form{term ? (looksLikeMobile ? " with this mobile filled in" : " with this name filled in") : ""}</span>
              </span>
            </button>
          </li>
        </ul>
      </div>
    </dialog>
  );
}
