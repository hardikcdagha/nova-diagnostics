"use client";

/**
 * Top-bar search with live suggestions: patients by name or mobile, and
 * orders by lab number. Choosing a patient opens their record; a lab number
 * (typed or scanned, or just its digits) opens that order; Enter with nothing chosen searches
 * the Patients screen.
 */

import { useEffect, useId, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { ArrowRight, ClipboardList, Search, UserRound } from "lucide-react";
import { findByLabNo, isFullLabNo, mayBeLabNo } from "@/lib/lab/labNo";
import { CURRENT_CHART, countText, loadOtherSources, mergeQuick } from "@/lib/lab/people";
import { staffSupabase as db } from "@/lib/supabase/staffClient";
import { openPage } from "@/lib/lab/openPage";

type Row = {
  id: string;
  lab_no: string;
  visit_date: string;
  patient_id: string | null;
  patient_name: string;
  age_years: number | null;
  age_months: number | null;
  age_days: number | null;
  sex: string;
  mobile: string | null;
  status: string;
};
type Item =
  | { kind: "patient"; key: string; name: string; detail: string; visits: number; reports: number; last: string }
  | { kind: "order"; id: string; lab_no: string; name: string; date: string; status: string }
  | { kind: "all"; q: string };

const COLUMNS = `id, lab_no, visit_date, patient_id, patient_name, age_years, age_months, age_days, sex, mobile, status, email, date_of_birth, address, ${CURRENT_CHART}`;
const shortDate = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const STATUS: Record<string, string> = { registered: "To collect", collected: "Collected", in_progress: "Results pending", ready: "Ready", published: "Released", cancelled: "Cancelled" };

export const GLOBAL_SEARCH_ID = "staff-global-search";

export function GlobalSearch() {
  const pathname = usePathname();
  const listId = useId();
  const wrap = useRef<HTMLDivElement>(null);
  const [q, setQ] = useState("");
  const [items, setItems] = useState<Item[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [loading, setLoading] = useState(false);

  const term = q.trim();

  useEffect(() => {
    const s = term.replace(/[,()"\\%*:]/g, " ").trim();
    if (s.length < 2 && !mayBeLabNo(s)) {
      void Promise.resolve().then(() => {
        setItems([]);
        setLoading(false);
      });
      return;
    }
    let stale = false;
    void Promise.resolve().then(() => setLoading(true));
    const t = window.setTimeout(async () => {
      const digits = s.replace(/\D/g, "");
      // One to three digits, or a whole lab number, can only be an order; more digits could also be part of a mobile.
      const orderOnly = /^\d{1,3}$/.test(s) || /^\d{6}-\d*$/.test(s) || isFullLabNo(s);
      const filter = digits.length >= 4 && digits.length >= s.replace(/\s/g, "").length - 2 ? `mobile.ilike.%${digits}%` : `patient_name.ilike.%${s}%`;
      // Orders, plus patients from reports uploaded before Nova Lab and patient records.
      const [byNumber, res, other] = await Promise.all([
        findByLabNo<Row>(s, COLUMNS, 5),
        orderOnly ? { data: [] } : db.from("lab_visits").select(COLUMNS).or(filter).order("created_at", { ascending: false }).limit(150),
        orderOnly ? { reports: [], records: [] } : loadOtherSources(s, { reports: 100, records: 30 }),
      ]);
      if (stale) return;
      setLoading(false);
      const rows = (res.data ?? []) as Row[];
      const people = mergeQuick(rows, other.reports, other.records).map((p) => ({ kind: "patient" as const, key: p.key, name: p.name, detail: p.detail, visits: p.visits, reports: p.reports, last: p.last }));
      const orders: Item[] = byNumber.map((r) => ({ kind: "order", id: r.id, lab_no: r.lab_no, name: r.patient_name, date: r.visit_date, status: r.status }));
      setItems([...orders, ...people.slice(0, 6), { kind: "all", q: s }]);
      setActive(-1);
    }, 200);
    return () => {
      stale = true;
      window.clearTimeout(t);
    };
  }, [term]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const toPatients = (query: string, person: string | null) => {
    const href = `/admin/lab/patients/?q=${encodeURIComponent(query)}${person ? `&p=${encodeURIComponent(person)}` : ""}`;
    openPage(href);
    // The Patients screen stays mounted when it is already open, so tell it directly.
    if (pathname?.startsWith("/admin/lab/patients")) window.dispatchEvent(new CustomEvent("nova:patient-search", { detail: { q: query, p: person } }));
  };

  const go = (it: Item) => {
    setOpen(false);
    setQ("");
    (document.getElementById(GLOBAL_SEARCH_ID) as HTMLInputElement | null)?.blur();
    if (it.kind === "order") openPage(`/admin/lab/visit/?id=${it.id}`);
    else if (it.kind === "patient") toPatients(it.name, it.key);
    else toPatients(it.q, null);
  };

  const submit = () => {
    if (active >= 0 && items[active]) return go(items[active]);
    if (!term) return;
    if (!mayBeLabNo(term)) return go({ kind: "all", q: term });
    // A scanned label, or a typed lab number that only one order has, goes straight to that order.
    void findByLabNo<Row>(term, COLUMNS, 2).then((hits) => {
      if (hits.length === 1) go({ kind: "order", id: hits[0].id, lab_no: hits[0].lab_no, name: hits[0].patient_name, date: hits[0].visit_date, status: hits[0].status });
      else go({ kind: "all", q: term });
    });
  };

  const show = open && (term.length >= 2 || mayBeLabNo(term));

  return (
    <div ref={wrap} role="search" className="relative min-w-0 max-w-xl flex-1">
      <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" aria-hidden="true" />
      <input
        id={GLOBAL_SEARCH_ID}
        type="search"
        autoComplete="off"
        role="combobox"
        aria-expanded={show}
        aria-controls={listId}
        aria-activedescendant={show && active >= 0 ? `${listId}-${active}` : undefined}
        aria-label="Search patients by name, mobile or lab number, or scan a barcode"
        placeholder="Find patient"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setOpen(true);
            setActive((i) => Math.min(i + 1, items.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((i) => Math.max(i - 1, -1));
          } else if (e.key === "Enter") {
            e.preventDefault();
            submit();
          } else if (e.key === "Escape") {
            setOpen(false);
          }
        }}
        className="h-11 w-full rounded-md border border-line-input bg-canvas pl-10 pr-3 text-sm text-fg outline-none transition-[border-color,box-shadow] placeholder:text-fg-subtle focus:border-focus focus:bg-surface focus:shadow-focus"
      />
      {show ? (
        <div className="absolute inset-x-0 top-full z-40 mt-1 overflow-hidden rounded-lg border border-line bg-surface shadow-lg">
          <ul id={listId} role="listbox" aria-label="Search suggestions" className="max-h-[60vh] overflow-y-auto p-1">
            {loading && items.length <= 1 ? <li className="px-3 py-2.5 text-sm text-fg-subtle">Searching…</li> : null}
            {items.map((it, i) => (
              <li
                key={it.kind === "patient" ? it.key : it.kind === "order" ? it.id : "all"}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={active === i}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => go(it)}
                className={`flex cursor-pointer items-center gap-3 rounded-md px-2.5 py-2 text-sm ${active === i ? "bg-surface-muted" : ""} ${it.kind === "all" ? "mt-1 border-t border-line pt-2.5" : ""}`}
              >
                {it.kind === "all" ? (
                  <>
                    <Search className="size-4 shrink-0 text-fg-subtle" aria-hidden="true" />
                    <span className="flex-1 text-fg-muted">
                      {items.length === 1 && !loading ? "No quick match. " : ""}Search all patients for <b className="text-fg">&ldquo;{it.q}&rdquo;</b>
                    </span>
                    <ArrowRight className="size-4 shrink-0 text-fg-subtle" aria-hidden="true" />
                  </>
                ) : it.kind === "patient" ? (
                  <>
                    <span className="grid size-8 shrink-0 place-items-center rounded-full bg-teal-50 text-accent">
                      <UserRound className="size-4" aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-fg">{it.name}</span>
                      <span className="block truncate text-xs text-fg-subtle">{it.detail}</span>
                    </span>
                    <span className="shrink-0 text-right text-xs text-fg-subtle">
                      {countText(it.visits, it.reports)}
                      <span className="block">Last {shortDate(it.last)}</span>
                    </span>
                  </>
                ) : (
                  <>
                    <span className="grid size-8 shrink-0 place-items-center rounded-full bg-surface-muted text-fg-subtle">
                      <ClipboardList className="size-4" aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-fg">{it.name}</span>
                      <span className="block truncate text-xs text-fg-subtle">
                        <span className="font-mono font-semibold">{it.lab_no}</span> · {shortDate(it.date)}
                      </span>
                    </span>
                    <span className="shrink-0 text-xs text-fg-subtle">{STATUS[it.status] ?? it.status}</span>
                  </>
                )}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
