"use client";

import {useVisit} from "@/components/VisitSelection";
import {useBookingCatalogue} from "@/components/booking/Catalogue";
import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowRight, Droplets, Moon, X } from "lucide-react";
import { packages } from "@/data/packages";
import { tests } from "@/data/tests";
import { cn, fastingLabel } from "@/lib/utils";

/* ---------- Doctor's shorthand ---------- */

// Shorthand doctors write on prescriptions, mapped to the lab's tests.
const ALIASES: Record<string, string> = {
  cbc: "cbc", cbp: "cbc", hemogram: "cbc", haemogram: "cbc", "complete blood count": "cbc", hb: "cbc",
  tft: "thyroid-profile", "t3 t4 tsh": "thyroid-profile", t3t4tsh: "thyroid-profile", "thyroid profile": "thyroid-profile", "thyroid function": "thyroid-profile",
  tsh: "tsh",
  hba1c: "hba1c", a1c: "hba1c", "glycated": "hba1c", "glycosylated": "hba1c",
  fbs: "fasting-blood-sugar", fbg: "fasting-blood-sugar", "fasting sugar": "fasting-blood-sugar", "bsl f": "fasting-blood-sugar", "bsf": "fasting-blood-sugar",
  ppbs: "post-prandial-blood-sugar", pp: "post-prandial-blood-sugar", ppbg: "post-prandial-blood-sugar", "pp sugar": "post-prandial-blood-sugar", "bsl pp": "post-prandial-blood-sugar",
  lipid: "lipid-profile", "lipid profile": "lipid-profile", lp: "lipid-profile", cholesterol: "lipid-profile",
  lft: "liver-function-test", "liver function": "liver-function-test",
  kft: "kidney-function-test", rft: "kidney-function-test", "renal function": "kidney-function-test", "kidney function": "kidney-function-test",
  "vit d": "vitamin-d", "vitamin d": "vitamin-d", "25 oh": "vitamin-d", "25-oh": "vitamin-d", "vit d3": "vitamin-d",
  b12: "vitamin-b12", "vit b12": "vitamin-b12", "vitamin b12": "vitamin-b12",
  "urine r/m": "urine-routine", "urine rm": "urine-routine", "urine routine": "urine-routine", ure: "urine-routine", urine: "urine-routine",
  ns1: "dengue-ns1", dengue: "dengue-ns1",
  mp: "malaria-parasite-test", malaria: "malaria-parasite-test",
  crp: "crp", esr: "esr",
  "blood group": "blood-group", "abo rh": "blood-group", "abo": "blood-group",
  iron: "iron-profile", "iron studies": "iron-profile", "iron profile": "iron-profile",
  electrolytes: "electrolytes", "na k": "electrolytes", "na+ k+": "electrolytes", "serum electrolytes": "electrolytes",
  "fever panel": "fever-panel",
};

const bySlug = new Map(tests.map((t) => [t.slug, t]));

/** Splits a line like "CBC, LFT + TFT / FBS" and matches each part to a test. */
export function decode(text: string) {
  const found: string[] = [];
  const unknown: string[] = [];
  const parts = text
    .toLowerCase()
    .replace(/\n/g, ",")
    .split(/[,;+/&]| and /)
    .map((p) => p.replace(/[.()]/g, " ").replace(/\s+/g, " ").trim())
    .filter(Boolean);
  for (const part of parts) {
    const slug = ALIASES[part] ?? ALIASES[part.replace(/\s/g, "")] ?? tests.find((t) => t.name.toLowerCase() === part)?.slug;
    if (slug) {
      if (!found.includes(slug)) found.push(slug);
    } else if (part.length > 1) unknown.push(part);
  }
  return { found, unknown };
}

const EXAMPLES = ["CBC, LFT, KFT", "TFT + HbA1c", "FBS, PPBS, Lipid", "Vit D, B12"];

export function PrescriptionDecoder() {
  const cart=useVisit();
  const cat=useBookingCatalogue();

  const [text, setText] = useState("CBC, TFT, FBS");
  const { found, unknown } = useMemo(() => decode(text), [text]);
  const items = found.map((s) => bySlug.get(s)!).filter(Boolean);

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-14">
      <div>
        <label htmlFor="rx-input" className="text-sm font-medium text-fg">
          Type what your doctor wrote
        </label>
        <textarea
          id="rx-input"
          rows={3}
          value={text}
          onChange={(e) => setText(e.target.value)}
          spellCheck={false}
          placeholder="e.g. CBC, LFT, TSH"
          className="mt-2 w-full resize-none rounded-lg border border-line-input bg-surface px-4 py-3 font-mono text-lg tracking-wide text-fg shadow-xs outline-none placeholder:text-fg-subtle focus:border-focus focus:shadow-focus"
        />
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <span className="text-fg-subtle">Try:</span>
          {EXAMPLES.map((e) => (
            <button key={e} type="button" onClick={() => setText(e)} className="rounded-md border border-line bg-surface px-2.5 py-1 font-mono text-[13px] text-fg-muted hover:border-line-strong hover:text-fg">
              {e}
            </button>
          ))}
        </div>
        <p className="mt-5 text-sm leading-6 text-fg-subtle">
          Can&apos;t read it at all?{" "}
          <Link href="/upload-prescription/" className="font-medium text-accent hover:underline">
            Send a photo
          </Link>{" "}
          and the lab team will read it for you.
        </p>
      </div>

      <div aria-live="polite">
        {items.length ? (
          <>
            <ol className="divide-y divide-line border-y border-line">
              {items.map((t) => (
                <li key={t.slug} className="grid grid-cols-[4.5rem_1fr] gap-x-4 gap-y-1 py-4 sm:grid-cols-[5.5rem_1fr_auto]">
                  <span className="row-span-2 pt-0.5 font-mono text-sm font-semibold uppercase text-accent">
                    {Object.entries(ALIASES).find(([, v]) => v === t.slug)?.[0].toUpperCase().slice(0, 7)}
                  </span>
                  <div className="min-w-0">
                    <Link href={`/tests/${t.slug}/`} className="font-semibold text-fg hover:text-accent">
                      {t.name}
                    </Link>
                    <p className="mt-0.5 text-sm leading-6 text-fg-muted">{t.description}</p>
                  </div>
                  <p className="col-start-2 text-xs text-fg-subtle sm:col-start-3 sm:row-start-1 sm:text-right">
                    {t.sampleType}
                    <br className="hidden sm:block" />
                    <span className="sm:hidden"> · </span>
                    {fastingLabel(t.fasting)}
                  </p>
                </li>
              ))}
            </ol>
            {unknown.length ? (
              <p className="mt-3 text-sm text-fg-muted">
                Not sure about <b className="font-mono text-fg">{unknown.slice(0, 3).join(", ")}</b>. Book anyway and the lab will check it with you.
              </p>
            ) : null}
            {cat.error?<button onClick={cat.refresh}>Retry prices</button>:
             !cat.ready?<p>Checking prices…</p>:found.some(slug=>!cat.prices.has(slug))?<Link href="/upload-prescription/">Send for lab review</Link>:
             <button type="button" className="nova-action" disabled={!cart.ready} onClick={async()=>{
               if(await cart.save(old=>({selected:[...new Set([...old.selected,...found])],prices:{...old.prices,...Object.fromEntries(found.map(s=>[s,cat.prices.get(s)!.price_inr]))}})))cart.setOpen(true)
             }}>Add {items.length===1?"test":items.length+" tests"} to cart <ArrowRight className="size-4" aria-hidden/></button>}
          </>
        ) : (
          <div className="flex h-full min-h-48 flex-col justify-center rounded-lg border border-dashed border-line-strong p-6 text-center">
            <p className="font-medium text-fg">{text.trim() ? "We didn't recognise that yet" : "Your tests will appear here"}</p>
            <p className="mt-1 text-sm text-fg-muted">Use commas between tests, like CBC, LFT, TSH. Or send us a photo.</p>
          </div>
        )}
      </div>
    </div>
  );
}

/* ---------- Fasting planner ---------- */

// Only rules already stated in the lab's own test and package data.
// Packages first: where a package and a test share a name, the package states the hours.
const PLANNABLE = [
  ...packages.filter((p) => /\d/.test(p.fasting)).map((p) => ({ slug: p.slug, name: p.name, fasting: p.fasting })),
  ...tests.filter((t) => !/^no$/i.test(t.fasting)).map((t) => ({ slug: t.slug, name: t.name, fasting: t.fasting })),
].filter((x, i, all) => all.findIndex((y) => y.slug === x.slug) === i);

/** [minimum, maximum] fasting hours stated in a rule like "12–14 hours fasting required". */
function hoursFrom(rule: string): [number, number] | null {
  const m = rule.match(/(\d+)\s*(?:[–-]\s*(\d+))?\s*hours?\s*fasting/i);
  if (!m) return null;
  return [Number(m[1]), Number(m[2] ?? m[1])];
}

const TIMES = ["06:30", "07:00", "07:30", "08:00", "08:30", "09:00", "09:30", "10:00"];
const fmt = (mins: number) => {
  const m = ((mins % 1440) + 1440) % 1440;
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return `${((h + 11) % 12) + 1}:${String(mm).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
};

export function FastingPlanner() {
  const [picked, setPicked] = useState<string[]>(["lipid-profile"]);
  const [time, setTime] = useState("07:30");
  const chosen = PLANNABLE.filter((p) => picked.includes(p.slug));
  // The window that satisfies every chosen test: at least the longest minimum,
  // and no more than the shortest maximum (if those cross, the minimum wins).
  const ranges = chosen.map((c) => hoursFrom(c.fasting)).filter((r): r is [number, number] => r != null);
  const minH = ranges.length ? Math.max(...ranges.map((r) => r[0])) : 0;
  const maxH = ranges.length ? Math.max(minH, Math.min(...ranges.map((r) => r[1]))) : 0;
  const hours = minH;
  const unnumbered = chosen.filter((c) => hoursFrom(c.fasting) == null);
  const [hh, mm] = time.split(":").map(Number);
  const collection = hh * 60 + mm;
  const latest = collection - minH * 60;
  const earliest = collection - maxH * 60;

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-14">
      <div className="flex flex-col gap-6">
        <fieldset>
          <legend className="text-sm font-medium text-fg-inverse">Tests that need preparation</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {PLANNABLE.map((p) => {
              const on = picked.includes(p.slug);
              return (
                <button
                  key={p.slug}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setPicked((l) => (on ? l.filter((x) => x !== p.slug) : [...l, p.slug]))}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-colors",
                    on ? "border-teal-300 bg-teal-300 text-ink-950" : "border-white/20 text-ink-100 hover:border-white/40",
                  )}
                >
                  {on ? <X className="size-3.5" aria-hidden="true" /> : null}
                  {p.name}
                </button>
              );
            })}
          </div>
        </fieldset>
        <div>
          <label htmlFor="fp-time" className="text-sm font-medium text-fg-inverse">
            Collection time
          </label>
          <div id="fp-time" role="radiogroup" aria-label="Collection time" className="mt-2 flex flex-wrap gap-2">
            {TIMES.map((t) => {
              const [h, m] = t.split(":").map(Number);
              return (
                <button
                  key={t}
                  type="button"
                  role="radio"
                  aria-checked={time === t}
                  onClick={() => setTime(t)}
                  className={cn("rounded-md border px-3 py-1.5 font-mono text-sm tabular transition-colors", time === t ? "border-white bg-white text-ink-950" : "border-white/20 text-ink-100 hover:border-white/40")}
                >
                  {fmt(h * 60 + m)}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-6 sm:p-8" aria-live="polite">
        {!chosen.length ? (
          <p className="text-ink-200">Pick a test to see how to prepare.</p>
        ) : hours > 0 ? (
          <>
            <p className="flex items-center gap-2 text-sm text-ink-200">
              <Moon className="size-4" aria-hidden="true" /> {earliest === latest ? "Last meal by" : "Finish your last meal between"}
            </p>
            <p className="mt-1 font-display text-5xl font-medium tabular text-fg-inverse sm:text-6xl">
              {earliest === latest ? fmt(latest) : (
                <>
                  {fmt(earliest)} <span className="text-ink-300">and</span> {fmt(latest)}
                </>
              )}
            </p>
            <p className="mt-2 text-ink-200">
              {latest < 0 ? "the evening before" : "on the day"}, for {minH === maxH ? minH : `${minH} to ${maxH}`} hours of fasting before a {fmt(collection)} collection.
            </p>
          </>
        ) : (
          <>
            <p className="font-display text-3xl font-medium text-fg-inverse">The lab will tell you</p>
            <p className="mt-2 text-ink-200">These tests have their own instructions. We confirm them when we call to confirm your slot.</p>
          </>
        )}
        {chosen.length ? (
          <ul className="mt-6 flex flex-col gap-2 border-t border-white/10 pt-5 text-sm text-ink-100">
            <li className="flex gap-2">
              <Droplets className="mt-0.5 size-4 shrink-0 text-teal-300" aria-hidden="true" /> Plain water is fine while fasting.
            </li>
            {chosen.map((c) => (
              <li key={c.slug} className="flex gap-2">
                <span className="mt-2 size-1 shrink-0 rounded-full bg-ink-300" aria-hidden="true" />
                <span>
                  <b className="font-semibold text-fg-inverse">{c.name}:</b> {fastingLabel(c.fasting).toLowerCase()}
                </span>
              </li>
            ))}
            {unnumbered.length && hours > 0 ? <li className="text-ink-300">For tests marked &quot;as advised&quot;, the lab confirms the exact preparation.</li> : null}
          </ul>
        ) : null}
      </div>
    </div>
  );
}
