"use client";

/**
 * Admin only: the two doctors' signatures printed on every report. They are
 * kept privately in the reports storage (never on the public website). A
 * photo or scan works: the paper is made transparent, and the signature is
 * saved as a one-page PDF because that storage accepts only PDFs.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { Upload } from "lucide-react";
import { PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFRef, decodePDFRawStream } from "pdf-lib";
import { Button, Card, useFeedback } from "@/components/ds";
import { SIGNATURE_PATHS } from "@/lib/lab/reportPdf";
import { staffSupabase as db } from "@/lib/supabase/staffClient";

type Key = keyof typeof SIGNATURE_PATHS;

const PEOPLE: Array<{ key: Key; name: string; role: string }> = [
  { key: "microbiologist", name: "Chandresh Dagha", role: "Microbiologist (left on the report)" },
  { key: "pathologist", name: "Dr. Sujeet N. Singh", role: "Pathologist (right on the report)" },
];

/** Paper to transparent, ink kept, trimmed to the signature and saved as PNG. */
async function toTransparentPng(file: File): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("That file isn't an image."));
      i.src = url;
    });
    const scale = Math.min(1, 900 / Math.max(img.width, img.height));
    const w = Math.round(img.width * scale);
    const h = Math.round(img.height * scale);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(img, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h);
    const px = data.data;
    // An image that already has a transparent background is kept as it is (only trimmed).
    let clear = 0;
    for (let i = 3; i < px.length; i += 16) if (px[i] < 250) clear++;
    const alreadyTransparent = clear > px.length / 16 / 20;
    // Paper brightness: the 90th percentile, so phone photos of off-white paper work too.
    const lums: number[] = [];
    for (let i = 0; i < px.length; i += 16) lums.push((px[i] + px[i + 1] + px[i + 2]) / 3);
    lums.sort((a, b) => a - b);
    const paper = lums[Math.floor(lums.length * 0.9)] ?? 255;
    let minX = w, minY = h, maxX = -1, maxY = -1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        let a = px[i + 3];
        if (!alreadyTransparent) {
          const lum = (px[i] + px[i + 1] + px[i + 2]) / 3;
          a = Math.max(0, Math.min(255, Math.round(((paper - 20 - lum) * 255) / Math.max(60, paper * 0.65))));
        }
        px[i + 3] = a > 8 ? a : 0;
        if (a > 8) {
          minX = Math.min(minX, x);
          minY = Math.min(minY, y);
          maxX = Math.max(maxX, x);
          maxY = Math.max(maxY, y);
        }
      }
    }
    if (maxX < 0) throw new Error("No signature found in that image.");
    ctx.putImageData(data, 0, 0);
    const pad = 6;
    const cx = Math.max(0, minX - pad);
    const cy = Math.max(0, minY - pad);
    const cw = Math.min(w, maxX + pad) - cx;
    const ch = Math.min(h, maxY + pad) - cy;
    const out = document.createElement("canvas");
    out.width = cw;
    out.height = ch;
    out.getContext("2d")!.drawImage(canvas, cx, cy, cw, ch, 0, 0, cw, ch);
    return await new Promise<Blob>((resolve, reject) => out.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't prepare the image."))), "image/png"));
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Draws the signature image inside a stored signature PDF to a PNG for the preview. */
async function previewFromPdf(bytes: ArrayBuffer): Promise<string | null> {
  const pdf = await PDFDocument.load(bytes);
  for (const [, obj] of pdf.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream) || obj.dict.get(PDFName.of("Subtype")) !== PDFName.of("Image")) continue;
    const smaskRef = obj.dict.get(PDFName.of("SMask"));
    if (!(smaskRef instanceof PDFRef)) continue;
    const smask = pdf.context.lookup(smaskRef);
    if (!(smask instanceof PDFRawStream)) continue;
    const w = (obj.dict.get(PDFName.of("Width")) as PDFNumber).asNumber();
    const h = (obj.dict.get(PDFName.of("Height")) as PDFNumber).asNumber();
    const rgb = decodePDFRawStream(obj).decode();
    const alpha = decodePDFRawStream(smask).decode();
    if (rgb.length < w * h * 3 || alpha.length < w * h) continue;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d")!;
    const img = ctx.createImageData(w, h);
    for (let i = 0; i < w * h; i++) {
      img.data[i * 4] = rgb[i * 3];
      img.data[i * 4 + 1] = rgb[i * 3 + 1];
      img.data[i * 4 + 2] = rgb[i * 3 + 2];
      img.data[i * 4 + 3] = alpha[i];
    }
    ctx.putImageData(img, 0, 0);
    return canvas.toDataURL("image/png");
  }
  return null;
}

export function ReportSignatures() {
  const { toast } = useFeedback();
  const [previews, setPreviews] = useState<Partial<Record<Key, string | null>>>({});
  const [busy, setBusy] = useState<Key | null>(null);
  const inputs = useRef<Partial<Record<Key, HTMLInputElement | null>>>({});

  const load = useCallback(async () => {
    const next: Partial<Record<Key, string | null>> = {};
    await Promise.all(
      PEOPLE.map(async (p) => {
        const { data } = await db.storage.from("reports").download(SIGNATURE_PATHS[p.key]);
        next[p.key] = data ? await previewFromPdf(await data.arrayBuffer()).catch(() => null) : null;
      }),
    );
    setPreviews(next);
  }, []);

  useEffect(() => {
    void (async () => load())();
  }, [load]);

  const upload = async (key: Key, file: File | undefined) => {
    if (!file) return;
    setBusy(key);
    try {
      const png = await toTransparentPng(file);
      const pdf = await PDFDocument.create();
      const img = await pdf.embedPng(await png.arrayBuffer());
      const page = pdf.addPage([img.width / 2, img.height / 2]);
      page.drawImage(img, { x: 0, y: 0, width: img.width / 2, height: img.height / 2 });
      const bytes = await pdf.save();
      const blob = new Blob([bytes as BlobPart], { type: "application/pdf" });
      const { error } = await db.storage.from("reports").upload(SIGNATURE_PATHS[key], blob, { contentType: "application/pdf", upsert: true, cacheControl: "60" });
      if (error) throw new Error(error.message);
      toast({ tone: "success", title: "Signature saved", description: "It prints on reports from now on." });
      await load();
    } catch (e) {
      toast({ tone: "danger", title: "Couldn't save the signature", description: e instanceof Error ? e.message : undefined });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="grid max-w-3xl gap-4">
      <Card>
        <h2 className="font-semibold text-fg">Report signatures</h2>
        <p className="mt-1 text-sm text-fg-subtle">Printed above each doctor&apos;s name on every page of every report. Upload a scan or a clear photo of the signature on white paper.</p>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          {PEOPLE.map((p) => {
            const src = previews[p.key];
            return (
              <div key={p.key} className="rounded-lg border border-line p-4">
                <div className="grid h-28 place-items-center rounded-md bg-surface-muted">
                  {src === undefined ? (
                    <span className="text-sm text-fg-subtle">Loading…</span>
                  ) : src ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={src} alt={`${p.name}'s signature`} className="max-h-24 max-w-full object-contain" />
                  ) : (
                    <span className="text-sm text-fg-subtle">No signature yet</span>
                  )}
                </div>
                <p className="mt-3 font-medium text-fg">{p.name}</p>
                <p className="text-xs text-fg-subtle">{p.role}</p>
                <input
                  ref={(el) => {
                    inputs.current[p.key] = el;
                  }}
                  type="file"
                  accept="image/png,image/jpeg"
                  className="sr-only"
                  tabIndex={-1}
                  aria-hidden="true"
                  onChange={(e) => {
                    void upload(p.key, e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
                <Button variant="secondary" className="mt-3" icon={<Upload />} loading={busy === p.key} disabled={busy !== null} onClick={() => inputs.current[p.key]?.click()}>
                  {src ? "Replace signature" : "Upload signature"}
                </Button>
              </div>
            );
          })}
        </div>
      </Card>
    </div>
  );
}
