"use client";

import { Camera, FileText, UploadCloud, X } from "lucide-react";
import { useId, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { cn } from "@/lib/utils";

export const PRESCRIPTION_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp"];
export const PRESCRIPTION_ACCEPT = ".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp";

function formatSize(bytes: number) {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1).replace(/\.0$/, "")} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/**
 * Styled file picker with drag and drop and, on phones, a "Take a photo"
 * button. Validates type and size and reports a single file to the parent.
 */
export function FileDrop({
  id,
  file,
  onChange,
  error,
  onError,
  maxBytes,
  types = PRESCRIPTION_TYPES,
  accept = PRESCRIPTION_ACCEPT,
  hint,
}: {
  id: string;
  file: File | null;
  onChange: (file: File | null) => void;
  error?: string;
  onError: (message: string) => void;
  maxBytes: number;
  types?: string[];
  accept?: string;
  hint?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const hintId = useId();

  function take(selected: File | null | undefined) {
    if (!selected) return;
    if (!types.includes(selected.type)) {
      onError(
        /heic|heif/i.test(selected.type || selected.name)
          ? "This iPhone photo format isn't supported. Use “Take a photo”, or pick it from your Photos library so it's saved as JPG."
          : "Please choose a PDF, JPG, PNG or WEBP file.",
      );
      return;
    }
    if (selected.size > maxBytes) {
      onError(`That file is ${formatSize(selected.size)}. Please choose one under ${formatSize(maxBytes)}.`);
      return;
    }
    onError("");
    onChange(selected);
  }

  function onInput(e: ChangeEvent<HTMLInputElement>) {
    take(e.target.files?.[0]);
    e.target.value = "";
  }

  function onDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragging(false);
    take(e.dataTransfer.files?.[0]);
  }

  if (file) {
    return (
      <div className="flex items-center gap-4 rounded-md border border-line-strong bg-surface p-4">
        <span className="grid size-10 shrink-0 place-items-center rounded-md bg-teal-50 text-accent">
          <FileText className="size-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-fg">{file.name}</p>
          <p className="text-xs text-fg-subtle">{formatSize(file.size)}</p>
        </div>
        <button
          type="button"
          onClick={() => onChange(null)}
          className="inline-flex items-center gap-1.5 rounded-sm px-2 py-1.5 text-sm font-medium text-fg-muted hover:bg-surface-muted hover:text-fg"
        >
          <X className="size-4" aria-hidden="true" />
          Remove
        </button>
      </div>
    );
  }

  return (
    <div>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={cn(
          "flex flex-col items-center rounded-md border border-dashed px-6 py-8 text-center transition-colors",
          dragging ? "border-focus bg-teal-50" : "border-line-strong bg-canvas",
          error && "border-danger",
        )}
      >
        <UploadCloud className="size-7 text-fg-subtle" aria-hidden="true" />
        <p className="mt-3 text-sm text-fg-muted">
          <span className="hidden sm:inline">Drag a file here, or </span>
          <button
            type="button"
            id={id}
            onClick={() => inputRef.current?.click()}
            aria-describedby={error ? `${hintId} ${id}-error` : hintId}
            className="font-semibold text-accent underline-offset-4 hover:underline"
          >
            choose a file
          </button>
        </p>
        <p id={hintId} className="mt-1 text-xs text-fg-subtle">
          {hint ?? `PDF, JPG, PNG or WEBP, up to ${formatSize(maxBytes)}`}
        </p>
        <button
          type="button"
          onClick={() => cameraRef.current?.click()}
          className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-md border border-line-strong bg-surface px-4 text-sm font-semibold text-fg sm:hidden"
        >
          <Camera className="size-4 text-accent" aria-hidden="true" />
          Take a photo
        </button>
      </div>
      <input ref={inputRef} type="file" accept={accept} onChange={onInput} className="sr-only" tabIndex={-1} aria-hidden="true" />
      <input
        ref={cameraRef}
        type="file"
        accept="image/jpeg,image/png"
        capture="environment"
        onChange={onInput}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
      />
    </div>
  );
}
