"use client";

import { useEffect, useRef, useState } from "react";
import { ExternalLink, FileText, Mail, MessageSquare, Phone, ScrollText, Search, Trash2, X } from "lucide-react";
import { useAdminEmailComposer } from "@/components/admin/AdminEmailComposer";
import { staffSupabase as supabase } from "@/lib/supabase/staffClient";
import type { PrescriptionRequest } from "@/lib/supabase/types";
import { InlineAlert } from "@/components/admin/InlineAlert";
import { formatDateIST, formatDateTimeIST } from "@/lib/format";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

// Auto-refresh only fires when idle for this long
const IDLE_THRESHOLD_MS = 30_000;

// Only these staff members can delete entries
const ADMIN_EMAILS = new Set([
  "hardikd@novadiagnosticslab.com",
  "daghac@novadiagnosticslab.com",
  "sujeetsingh@novadiagnosticslab.com",
]);

const STATUSES = ["New", "Viewed", "Contacted", "Booked", "Completed", "Cancelled"] as const;

const STATUS_CHIP: Record<string, string> = {
  New:       "bg-sky-100 text-sky-700",
  Viewed:    "bg-slate-100 text-slate-600",
  Contacted: "bg-amber-100 text-amber-700",
  Booked:    "bg-teal-100 text-teal-700",
  Completed: "bg-emerald-100 text-emerald-700",
  Cancelled: "bg-rose-100 text-rose-700",
};

export default function PrescriptionRequestsPage() {
  const { openComposer } = useAdminEmailComposer();
  const [rows, setRows] = useState<PrescriptionRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<PrescriptionRequest | null>(null);
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [signedUrl, setSignedUrl] = useState<string | null>(null);
  const [loadingUrl, setLoadingUrl] = useState(false);
  const [canDelete, setCanDelete] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastActivityRef = useRef(0);

  async function load() {
    const { data, error } = await supabase
      .from("prescription_requests")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) {
      setLoadError("Couldn't load prescription requests. Check your connection and refresh the page.");
    } else {
      setLoadError(null);
      setRows(data ?? []);
    }
    setLoading(false);
  }

  // Check if the current staff member is allowed to delete entries
  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session?.user.email && ADMIN_EMAILS.has(session.user.email)) {
        setCanDelete(true);
      }
    });
  }, []);

  // Track user activity so auto-refresh is suppressed during active use
  useEffect(() => {
    lastActivityRef.current = Date.now();
    const touch = () => { lastActivityRef.current = Date.now(); };
    const evts = ["mousemove", "mousedown", "keydown", "touchstart", "scroll", "click"] as const;
    evts.forEach((ev) => window.addEventListener(ev, touch, { passive: true }));
    return () => evts.forEach((ev) => window.removeEventListener(ev, touch));
  }, []);

  // Load once on mount; auto-refresh every 60 s only when idle for 30+ s
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
    intervalRef.current = setInterval(() => {
      if (Date.now() - lastActivityRef.current > IDLE_THRESHOLD_MS) load();
    }, 60_000);
    return () => { if (intervalRef.current) clearInterval(intervalRef.current); };
  }, []);

  async function updateStatus(id: string, status: string) {
    const { error } = await supabase.from("prescription_requests").update({ status }).eq("id", id);
    if (error) {
      setActionError(`Status was not changed to "${status}". Please try again.`);
      return;
    }
    setRows((prev) => prev.map((r) => r.id === id ? { ...r, status } : r));
    if (selected?.id === id) setSelected((s) => s ? { ...s, status } : s);
  }

  async function saveNotes() {
    if (!selected) return;
    setSaving(true);
    const { error } = await supabase.from("prescription_requests").update({ staff_notes: notes }).eq("id", selected.id);
    if (error) {
      setActionError("Notes were not saved. Your text is still in the box; please try again.");
      setSaving(false);
      return;
    }
    setRows((prev) => prev.map((r) => r.id === selected.id ? { ...r, staff_notes: notes } : r));
    setSelected((s) => s ? { ...s, staff_notes: notes } : s);
    setSaving(false);
  }

  async function getSignedUrl(filePath: string) {
    setLoadingUrl(true);
    setSignedUrl(null);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch(
        `${SUPABASE_URL}/storage/v1/object/sign/prescriptions/${filePath}`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            apikey: SUPABASE_ANON_KEY,
            Authorization: `Bearer ${session?.access_token}`,
          },
          body: JSON.stringify({ expiresIn: 300 }),
        }
      );
      const json = await res.json();
      if (json.signedURL) {
        setSignedUrl(`${SUPABASE_URL}/storage/v1${json.signedURL}`);
      } else {
        setActionError("Couldn't open the prescription file. Please try again.");
      }
    } catch {
      setActionError("Couldn't open the prescription file. Check your connection and try again.");
    } finally {
      setLoadingUrl(false);
    }
  }

  function openDetail(row: PrescriptionRequest) {
    setSelected(row);
    setNotes(row.staff_notes ?? "");
    setActionError(null);
    setSignedUrl(null);
    if (row.status === "New") updateStatus(row.id, "Viewed");
  }

  async function deleteRow(id: string, e: React.MouseEvent) {
    e.stopPropagation();
    if (!confirm("Delete this prescription request permanently? This cannot be undone.")) return;
    setDeletingId(id);
    const { error } = await supabase.from("prescription_requests").delete().eq("id", id);
    if (error) {
      setActionError("The request was not deleted. Please try again.");
      setDeletingId(null);
      return;
    }
    setRows((prev) => prev.filter((r) => r.id !== id));
    if (selected?.id === id) setSelected(null);
    setDeletingId(null);
  }

  const filtered = rows.filter((r) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      r.full_name.toLowerCase().includes(q) ||
      r.mobile.includes(q) ||
      (r.email ?? "").toLowerCase().includes(q) ||
      (r.area_location ?? "").toLowerCase().includes(q)
    );
  });

  // Shared panel content — used by both mobile overlay and desktop side panel
  const renderPanelContent = () => {
    if (!selected) return null;
    return (
      <div className="space-y-4 text-sm">
        <InlineAlert message={actionError} onDismiss={() => setActionError(null)} />
        {/* Contact buttons */}
        <div className="flex gap-2">
          <a href={`tel:${selected.mobile}`} className="btn-secondary flex-1 justify-center gap-1.5 text-xs">
            <Phone className="size-3.5" /> Call
          </a>
          <a
            href={`https://wa.me/91${selected.mobile.replace(/\D/g, "").slice(-10)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="flex flex-1 items-center justify-center gap-1.5 rounded-[8px] bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
          >
            <MessageSquare className="size-3.5" /> WhatsApp
          </a>
          <button
            type="button"
            onClick={() => openComposer({ to: selected.email, recipientName: selected.full_name })}
            className="btn-secondary flex-1 justify-center gap-1.5 text-xs"
          >
            <Mail className="size-3.5" aria-hidden="true" /> Email
          </button>
        </div>

        {/* Info */}
        <dl className="space-y-2 text-xs">
          <div className="grid grid-cols-[6rem_1fr] gap-1">
            <dt className="font-semibold text-slate-500">Mobile</dt>
            <dd className="text-slate-700">{selected.mobile}</dd>
          </div>
          {selected.email ? (
            <div className="grid grid-cols-[6rem_1fr] gap-1">
              <dt className="font-semibold text-slate-500">Email</dt>
              <dd className="break-all text-slate-700">{selected.email}</dd>
            </div>
          ) : null}
          {selected.area_location ? (
            <div className="grid grid-cols-[6rem_1fr] gap-1">
              <dt className="font-semibold text-slate-500">Area</dt>
              <dd className="text-slate-700">{selected.area_location}</dd>
            </div>
          ) : null}
          {selected.preferred_service ? (
            <div className="grid grid-cols-[6rem_1fr] gap-1">
              <dt className="font-semibold text-slate-500">Contact via</dt>
              <dd className="text-slate-700">{selected.preferred_service}</dd>
            </div>
          ) : null}
          {selected.notes ? (
            <div>
              <dt className="mb-0.5 font-semibold text-slate-500">Notes</dt>
              <dd className="whitespace-pre-wrap text-slate-700">{selected.notes}</dd>
            </div>
          ) : null}
          <div className="grid grid-cols-[6rem_1fr] gap-1">
            <dt className="font-semibold text-slate-500">Received</dt>
            <dd className="text-slate-700">{formatDateTimeIST(selected.created_at)}</dd>
          </div>
        </dl>

        {/* Prescription file */}
        {selected.prescription_file_path ? (
          <div>
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">Prescription file</p>
            {signedUrl ? (
              <a
                href={signedUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-secondary w-full justify-center gap-1.5 text-xs"
              >
                <ExternalLink className="size-3.5" /> Open file
              </a>
            ) : (
              <button
                onClick={() => getSignedUrl(selected.prescription_file_path!)}
                disabled={loadingUrl}
                className="btn-secondary w-full justify-center gap-1.5 text-xs disabled:opacity-60"
              >
                <FileText className="size-3.5" />
                {loadingUrl ? "Loading…" : "View prescription"}
              </button>
            )}
          </div>
        ) : null}

        {/* Status */}
        <div>
          <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">Update status</p>
          <div className="flex flex-wrap gap-1.5">
            {STATUSES.map((s) => (
              <button
                key={s}
                onClick={() => updateStatus(selected.id, s)}
                className={`rounded-full px-2.5 py-0.5 text-xs font-semibold transition-opacity ${STATUS_CHIP[s]} ${selected.status === s ? "ring-2 ring-offset-1 ring-teal-400" : "opacity-60 hover:opacity-100"}`}
              >
                {s}
              </button>
            ))}
          </div>
        </div>

        {/* Staff notes */}
        <div>
          <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">Staff notes</p>
          <textarea
            className="w-full rounded-lg border border-slate-200 p-2 text-xs outline-none focus:border-teal-400 focus:ring-1 focus:ring-teal-400"
            rows={4}
            placeholder="Internal notes…"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
          <button
            onClick={saveNotes}
            disabled={saving}
            className="btn-primary mt-1.5 w-full text-xs disabled:opacity-60"
          >
            {saving ? "Saving…" : "Save notes"}
          </button>
        </div>

      </div>
    );
  };

  if (loading) {
    return (
      <div className="flex min-h-64 items-center justify-center">
        <div className="h-7 w-7 animate-spin rounded-full border-2 border-slate-300 border-t-[#061A33]" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <h1 className="text-2xl font-semibold text-slate-950">Prescription Requests</h1>
        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-500">
          {rows.length}
        </span>
      </div>

      <InlineAlert message={loadError} />
      <InlineAlert message={actionError} onDismiss={() => setActionError(null)} />

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
        <input
          className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm outline-none focus:border-teal-400 focus:ring-1 focus:ring-teal-400"
          placeholder="Search by name, mobile, or email…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {/* Mobile full-screen detail overlay */}
      {selected && (
        <div className="fixed inset-x-0 top-14 bottom-0 z-50 flex flex-col bg-white lg:hidden">
          <div className="shrink-0 flex items-start justify-between border-b border-slate-100 bg-white px-4 py-3 shadow-sm">
            <div className="min-w-0">
              <p className="truncate font-semibold text-slate-950">{selected.full_name}</p>
              <span className={`mt-1 inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_CHIP[selected.status] ?? STATUS_CHIP.Viewed}`}>
                <span className="mr-1 inline-block size-1.5 rounded-full bg-current" />
                {selected.status}
              </span>
            </div>
            <button
              onClick={() => setSelected(null)}
              aria-label="Close detail"
              className="ml-3 shrink-0 rounded-full p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            >
              <X className="size-5" aria-hidden="true" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto px-4 py-4">
            {renderPanelContent()}
          </div>
        </div>
      )}

      <div className="flex gap-5">
        {/* List */}
        <div className="card-premium min-w-0 flex-1 overflow-hidden">
          {filtered.length === 0 ? (
            <div className="flex flex-col items-center gap-3 px-5 py-12 text-center">
              <ScrollText className="size-8 text-slate-200" />
              <p className="text-sm text-slate-400">No prescription requests found.</p>
            </div>
          ) : (
            <div className="divide-y divide-slate-50">
              {filtered.map((r) => {
                const date = formatDateIST(r.created_at);
                const initial = r.full_name?.[0]?.toUpperCase() ?? "?";
                const isSelected = selected?.id === r.id;
                return (
                  <div
                    key={r.id}
                    className={`flex items-center transition-colors hover:bg-slate-50 ${
                      isSelected ? "border-l-2 border-[#061A33] bg-[#061A33]/5"
                      : r.status === "New" ? "border-l-2 border-sky-400 bg-sky-50/40"
                      : "border-l-2 border-transparent"
                    }`}
                  >
                    <button onClick={() => openDetail(r)} className="min-w-0 flex-1 px-5 py-3.5 text-left">
                      <div className="flex items-start gap-3">
                        <div className={`flex size-9 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${r.status === "New" ? "bg-sky-100 text-sky-700" : "bg-slate-100 text-slate-600"}`}>
                          {initial}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="truncate font-medium text-slate-950">{r.full_name}</p>
                            <div className="flex shrink-0 items-center gap-1.5">
                              {r.prescription_file_path ? (
                                <span className="flex items-center rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-600">
                                  <FileText className="mr-0.5 size-3" /> file
                                </span>
                              ) : null}
                              <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_CHIP[r.status] ?? STATUS_CHIP.Viewed}`}>
                                <span className="mr-1 inline-block size-1.5 rounded-full bg-current" />
                                {r.status}
                              </span>
                            </div>
                          </div>
                          <p className="mt-0.5 text-xs text-slate-500">
                            {r.mobile}{r.area_location ? ` · ${r.area_location}` : ""}{` · ${date}`}
                          </p>
                          {r.preferred_service ? <p className="mt-0.5 text-xs text-slate-400">Via: {r.preferred_service}</p> : null}
                        </div>
                      </div>
                    </button>
                    {canDelete && (
                      <button
                        onClick={(e) => deleteRow(r.id, e)}
                        disabled={deletingId === r.id}
                        className="mr-3 shrink-0 rounded p-1.5 text-slate-300 hover:bg-rose-50 hover:text-rose-500 disabled:opacity-40"
                        title="Delete entry"
                      >
                        {deletingId === r.id
                          ? <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-slate-200 border-t-rose-400" />
                          : <Trash2 className="size-4" />}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Desktop detail panel — hidden on mobile */}
        {selected ? (
          <div className="card-premium sticky top-0 hidden max-h-[calc(100vh-4.5rem)] w-80 shrink-0 flex-col overflow-hidden self-start lg:flex xl:w-96">
            <div className="shrink-0 flex items-start justify-between border-b border-slate-100 px-5 py-4">
              <div className="min-w-0">
                <p className="truncate font-semibold text-slate-950">{selected.full_name}</p>
                <span className={`mt-1 inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_CHIP[selected.status] ?? STATUS_CHIP.Viewed}`}>
                  <span className="mr-1 inline-block size-1.5 rounded-full bg-current" />
                  {selected.status}
                </span>
              </div>
              <button
                onClick={() => setSelected(null)}
                aria-label="Close prescription request detail"
                className="ml-3 shrink-0 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
              {renderPanelContent()}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
