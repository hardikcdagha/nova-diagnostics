"use client";

import { AlertTriangle, X } from "lucide-react";

/**
 * Minimal error banner for staff pages. Announced to screen readers and
 * dismissible. Temporary until the shared admin UI kit adds toasts.
 */
export function InlineAlert({
  message,
  onDismiss,
}: {
  message: string | null;
  onDismiss?: () => void;
}) {
  if (!message) return null;
  return (
    <div
      role="alert"
      className="flex items-start gap-3 rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
    >
      <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <p className="flex-1">{message}</p>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          className="rounded p-0.5 text-rose-500 hover:bg-rose-100 hover:text-rose-700"
          aria-label="Dismiss message"
        >
          <X className="size-4" />
        </button>
      )}
    </div>
  );
}

/**
 * Columns safe to load in bulk. Excludes the share token and its hash; the
 * token for a single report is fetched only when its detail view is open.
 */
export const REPORT_LIST_COLUMNS =
  "id, report_number, patient_id, patient_name, patient_mobile, patient_email, test_name, report_date, file_path, status, expires_at, revoked_at, download_count, max_downloads, uploaded_by, created_at, updated_at";
