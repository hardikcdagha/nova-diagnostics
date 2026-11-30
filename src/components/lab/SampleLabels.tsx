"use client";

import { useEffect, useMemo, useState } from "react";
import { Printer, Tag } from "lucide-react";
import { Button, Drawer, Select, Skeleton } from "@/components/ds";
import { barcodeSvg } from "@/lib/lab/barcode";
import { formatAge } from "@/lib/lab/logic";
import { staffSupabase } from "@/lib/supabase/staffClient";

type LabelVisit = { lab_no: string; patient_name: string; age_years: number | null; age_months: number | null; age_days: number | null; sex: string; created_at?: string | null };
type LabelTest = { test_id: string; test_name: string; status?: string };
type Tube = { container: string; sample: string; codes: string[] };

const SIZES = {
  "50x25": { w: 50, h: 25, label: "50 x 25 mm (standard)" },
  "38x25": { w: 38, h: 25, label: "38 x 25 mm (small)" },
  "75x50": { w: 75, h: 50, label: "75 x 50 mm (large)" },
} as const;
type SizeKey = keyof typeof SIZES;

function readSize(): SizeKey {
  try {
    const v = localStorage.getItem("nova-label-size");
    if (v && v in SIZES) return v as SizeKey;
  } catch {
    /* storage unavailable */
  }
  return "50x25";
}

/** One barcode label per sample container, printed on a label printer. */
export function SampleLabelsButton({ visit, tests, size = "sm", variant = "secondary" }: { visit: LabelVisit; tests: LabelTest[]; size?: "sm" | "md"; variant?: "secondary" | "primary" }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size={size} variant={variant} icon={<Tag />} onClick={() => setOpen(true)}>
        Print labels
      </Button>
      {open ? <SampleLabelsDrawer visit={visit} tests={tests} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function SampleLabelsDrawer({ visit, tests, onClose }: { visit: LabelVisit; tests: LabelTest[]; onClose: () => void }) {
  const [tubes, setTubes] = useState<Tube[] | null>(null);
  const [sizeKey, setSizeKey] = useState<SizeKey>("50x25");
  const [copies, setCopies] = useState(1);

  useEffect(() => {
    void Promise.resolve().then(() => setSizeKey(readSize()));
    const ids = [...new Set(tests.filter((t) => t.status !== "cancelled").map((t) => t.test_id))];
    void (async () => {
      const { data } = ids.length ? await staffSupabase.from("lab_tests").select("id, code, container, sample_type").in("id", ids) : { data: [] };
      const byId = new Map(((data ?? []) as Array<{ id: string; code: string; container: string | null; sample_type: string | null }>).map((t) => [t.id, t]));
      const groups = new Map<string, Tube>();
      for (const t of tests.filter((x) => x.status !== "cancelled")) {
        const info = byId.get(t.test_id);
        const container = info?.container?.trim() || "Sample";
        const sample = info?.sample_type?.trim() || "";
        const key = `${container}|${sample}`.toLowerCase();
        const g = groups.get(key) ?? { container, sample, codes: [] };
        g.codes.push(info?.code ?? t.test_name);
        groups.set(key, g);
      }
      setTubes([...groups.values()]);
    })();
  }, [tests]);

  const size = SIZES[sizeKey];
  const labels = useMemo(() => (tubes ?? []).flatMap((t) => Array.from({ length: copies }, () => t)), [tubes, copies]);

  // Print only the labels, from a separate print frame sized to the label. Printing the page
  // itself (with everything else hidden) gave blank pages, because the hidden page still takes space.
  const print = () => {
    try {
      localStorage.setItem("nova-label-size", sizeKey);
    } catch {
      /* ignore */
    }
    const area = document.getElementById("label-area");
    if (!area) return;
    const frame = document.createElement("iframe");
    frame.setAttribute("aria-hidden", "true");
    frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
    document.body.appendChild(frame);
    const doc = frame.contentDocument;
    const win = frame.contentWindow;
    if (!doc || !win) return frame.remove();
    // The app's own styles (fonts, sizes), then the label page size with no margins.
    const styles = [...document.querySelectorAll('link[rel="stylesheet"], style')].map((n) => n.outerHTML).join("");
    doc.open();
    doc.write(
      `<!doctype html><html><head><meta charset="utf-8">${styles}<style>
        @page { size: ${size.w}mm ${size.h}mm; margin: 0; }
        html, body { margin: 0; padding: 0; background: #fff; }
        .label-page { width: ${size.w}mm; height: ${size.h}mm; overflow: hidden; break-after: page; page-break-after: always; }
        .label-page:last-child { break-after: auto; page-break-after: auto; }
      </style></head><body>${area.innerHTML}</body></html>`,
    );
    doc.close();
    const go = () => {
      win.focus();
      win.print();
      window.setTimeout(() => frame.remove(), 1000);
    };
    // Wait for the copied stylesheets to load so the label prints with its layout.
    const links = [...doc.querySelectorAll('link[rel="stylesheet"]')] as HTMLLinkElement[];
    let pending = links.length;
    if (!pending) return void window.setTimeout(go, 50);
    const done = () => {
      pending -= 1;
      if (pending <= 0) window.setTimeout(go, 50);
    };
    links.forEach((l) => {
      l.addEventListener("load", done);
      l.addEventListener("error", done);
    });
    window.setTimeout(() => {
      if (pending > 0) {
        pending = 0;
        go();
      }
    }, 3000);
  };

  return (
    <Drawer
      open
      onClose={onClose}
      title="Sample labels"
      subtitle={`${visit.lab_no} · ${visit.patient_name}`}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
          <Button icon={<Printer />} onClick={print} disabled={!labels.length}>
            Print {labels.length} label{labels.length === 1 ? "" : "s"}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1.5 text-sm font-medium text-fg">
            Label size
            <Select value={sizeKey} onChange={(e) => setSizeKey(e.target.value as SizeKey)}>
              {Object.entries(SIZES).map(([k, s]) => (
                <option key={k} value={k}>
                  {s.label}
                </option>
              ))}
            </Select>
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium text-fg">
            Copies of each
            <Select value={String(copies)} onChange={(e) => setCopies(Number(e.target.value))}>
              {[1, 2, 3].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </Select>
          </label>
        </div>
        <p className="text-sm text-fg-subtle">One label per container. Set the printer to the same label size and no margins.</p>
        {!tubes ? (
          <Skeleton className="h-32 w-full" />
        ) : (
          <div className="flex flex-wrap gap-3">
            {tubes.map((t, i) => (
              <div key={i} className="rounded border border-line-strong bg-white p-1 shadow-xs" style={{ width: `${size.w * 3.2}px`, height: `${size.h * 3.2}px` }}>
                <LabelFace visit={visit} tube={t} />
              </div>
            ))}
          </div>
        )}
      </div>

      <div id="label-area" className="hidden">
        {labels.map((t, i) => (
          <div key={i} className="label-page" style={{ width: `${size.w}mm`, height: `${size.h}mm` }}>
            <LabelFace visit={visit} tube={t} />
          </div>
        ))}
      </div>
    </Drawer>
  );
}

function LabelFace({ visit, tube }: { visit: LabelVisit; tube: Tube }) {
  const bc = barcodeSvg(visit.lab_no, 40);
  const date = visit.created_at ? new Date(visit.created_at).toLocaleDateString("en-IN", { day: "2-digit", month: "short", timeZone: "Asia/Kolkata" }) : "";
  return (
    <div className="flex h-full w-full flex-col justify-between overflow-hidden px-[1.5mm] py-[1mm] font-sans leading-none text-black">
      <div className="flex items-baseline justify-between gap-1 text-[7.5pt]">
        <b className="truncate">{visit.patient_name}</b>
        <span className="shrink-0">
          {[formatAge(visit.age_years, visit.age_months, visit.age_days), visit.sex[0]?.toUpperCase()].filter(Boolean).join("/")}
        </span>
      </div>
      <svg viewBox={bc.viewBox} preserveAspectRatio="none" className="h-[45%] w-full" aria-label={`Barcode ${visit.lab_no}`}>
        {bc.rects.map((r, i) => (
          <rect key={i} x={r.x} y={0} width={r.w} height={bc.height} fill="#000" />
        ))}
      </svg>
      <div className="flex items-baseline justify-between gap-1 text-[7pt]">
        <b className="font-mono tracking-wide">{visit.lab_no}</b>
        <span>{date}</span>
      </div>
      <div className="truncate text-[6.5pt]">
        <b>{tube.container}</b>
        {tube.sample ? ` · ${tube.sample}` : ""} · {tube.codes.join(", ")}
      </div>
    </div>
  );
}
