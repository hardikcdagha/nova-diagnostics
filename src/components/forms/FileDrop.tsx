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
    if (!selected.size) {
      onError("This file is empty. Choose another photo or PDF.");
      return;
    }
    if (!types.includes(selected.type)) {
      onError(
        /heic|heif/i.test(selected.type || selected.name)
          ? "This iPhone photo format isn't supported. Use “Take a photo”, or pick it from your Photos library so it's saved as JPG."
          : "Please choose a PDF, JPG, PNG or WEBP file.",
      );
      return;
    }
    if (selected.size > maxBytes) {
      onError(`That file exceeds the ${formatSize(maxBytes)} limit. Choose a smaller file.`);
      return;
    }
    onError("");
    onChange(selected);
  }

  function onInput(e: ChangeEvent<HTMLInputElement>) {
    take(e.target.files?.[0]);
    e.target.value = "";
  }

  function onDrop(e: DragEvent<HTMLButtonElement>) {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files.length > 1) {
      onError("Choose one file. For several pages, upload a single PDF.");
      return;
    }
    take(e.dataTransfer.files?.[0]);
  }

  if (file) {
    return (
      <div className="nova-attached flex items-center gap-3 rounded-md border border-line-strong bg-surface p-4">
        <span className="grid size-10 shrink-0 place-items-center rounded-md bg-teal-50 text-accent">
          <FileText className="size-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="wrap-anywhere text-sm font-medium text-fg">{file.name}</p>
          <p className="text-xs text-fg-subtle">{formatSize(file.size)}</p>
        </div>
        <button
          type="button"
          onClick={() => {
            onChange(null);
            requestAnimationFrame(() => document.getElementById(id)?.focus());
          }}
          className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-sm px-2 py-1.5 text-sm font-medium text-fg-muted hover:bg-surface-muted hover:text-fg"
        >
          <X className="size-4" aria-hidden="true" />
          Remove
        </button>
      </div>
    );
  }

  return (
    <div>
      <button
        type="button"
        id={id}
        onClick={() => inputRef.current?.click()}
        aria-describedby={error ? `${hintId} ${id}-error` : hintId}
        data-invalid={!!error}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={cn(
          "nova-drop",
          dragging && "is-dragging",
        )}
      >
        <UploadCloud size={26} aria-hidden />
        <span><strong>Choose a file</strong><span className="hidden sm:inline"> or drop it here</span></span>
        <span id={hintId}>{hint ?? `PDF, JPG, PNG or WebP · Up to ${formatSize(maxBytes)}`}</span>
      </button>
      <button
        type="button"
        onClick={() => cameraRef.current?.click()}
        className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full border border-line-strong text-sm font-semibold sm:hidden"
      >
        <Camera className="size-4 text-accent" aria-hidden />
        Take a photo
      </button>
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
