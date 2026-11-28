"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Calendar, CheckCircle, Copy, ExternalLink, FileText, Home, Mail, MapPin, MessageSquare, Phone, Search, Trash2, X } from "lucide-react";
import { useAdminEmailComposer } from "@/components/admin/AdminEmailComposer";
import { staffSupabase as supabase } from "@/lib/supabase/staffClient";
import type { HomeCollectionRequest } from "@/lib/supabase/types";
import { InlineAlert } from "@/components/admin/InlineAlert";
import { formatDateIST, formatDateOnly, formatDateTimeIST } from "@/lib/format";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

const IDLE_THRESHOLD_MS = 30_000;

const ADMIN_EMAILS = new Set([
  "hardikd@novadiagnosticslab.com",
  "daghac@novadiagnosticslab.com",
  "sujeetsingh@novadiagnosticslab.com",
]);

const STATUSES = [
  "New", "Viewed", "Called", "Confirmed",
  "Sample Collected", "Completed", "Cancelled", "No Response",
] as const;

const STATUS_CHIP: Record<string, string> = {
  New:               "bg-sky-100 text-sky-700",
  Viewed:            "bg-slate-100 text-slate-600",
  Called:            "bg-amber-100 text-amber-700",
  Confirmed:         "bg-teal-100 text-teal-700",
  "Sample Collected":"bg-violet-100 text-violet-700",
  Completed:         "bg-emerald-100 text-emerald-700",
  Cancelled:         "bg-rose-100 text-rose-700",
  "No Response":     "bg-orange-100 text-orange-700",
};

export default function HomeCollectionsPage() {
  const { openComposer } = useAdminEmailComposer();
  const [rows, setRows] = useState<HomeCollectionRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<HomeCollectionRequest | null>(null);
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [signedUrl, setSignedUrl] = useState<string | null>(null);
  const [loadingUrl, setLoadingUrl] = useState(false);
  const [canDelete, setCanDelete] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastActivityRef = useRef(0);

  const [confirmedDate, setConfirmedDate] = useState("");
  const [confirmedTimeSlot, setConfirmedTimeSlot] = useState("");
  const [confirmedAddress, setConfirmedAddress] = useState("");
  const [confirmedTestPackage, setConfirmedTestPackage] = useState("");
  const [fastingInstructions, setFastingInstructions] = useState("");
  const [patientInstructions, setPatientInstructions] = useState("");
  const [savingConfirmation, setSavingConfirmation] = useState(false);
  const [emailApptState, setEmailApptState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [waCopied, setWaCopied] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  async function load() {
    const { data, error } = await supabase
      .from("home_collection_requests")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) {
      setLoadError("Couldn't load home collection requests. Check your connection and refresh the page.");
    } else {
      setLoadError(null);
      setRows(data ?? []);
    }
    setLoading(false);
  }

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session?.user.email && ADMIN_EMAILS.has(session.user.email)) setCanDelete(true);
    });
  }, []);

  useEffect(() => {
    lastActivityRef.current = Date.now();
    const touch = () => { lastActivityRef.current = Date.now(); };
    const evts = ["mousemove", "mousedown", "keydown", "touchstart", "scroll", "click"] as const;
    evts.forEach((ev) => window.addEventListener(ev, touch, { passive: true }));
    return () => evts.forEach((ev) => window.removeEventListener(ev, touch));
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
    intervalRef.current = setInterval(() => {
      if (Date.now() - lastActivityRef.current > IDLE_THRESHOLD_MS) load();
    }, 60_000);
    return () => { if (intervalRef.current) clearInterval(intervalRef.current); };
  }, []);

  async function updateStatus(id: string, status: string) {
    const { error } = await supabase.from("home_collection_requests").update({ status }).eq("id", id);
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
    const { error } = await supabase.from("home_collection_requests").update({ staff_notes: notes }).eq("id", selected.id);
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
        `${SUPABASE_URL}/storage/v1/object/sign/home-collection-prescriptions/${filePath}`,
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
      if (json.signedURL) setSignedUrl(`${SUPABASE_URL}/storage/v1${json.signedURL}`);
      else setActionError("Couldn't open the prescription file. Please try again.");
    } catch {
      setActionError("Couldn't open the prescription file. Check your connection and try again.");
    }
    finally { setLoadingUrl(false); }
  }

  function openDetail(row: HomeCollectionRequest) {
    setSelected(row);
    setNotes(row.staff_notes ?? "");
    setSignedUrl(null);
    setConfirmedDate(row.confirmed_date ?? "");
    setConfirmedTimeSlot(row.confirmed_time_slot ?? "");
    setConfirmedAddress(row.confirmed_address ?? "");
    setConfirmedTestPackage(row.confirmed_test_package ?? "");
    setFastingInstructions(row.fasting_instructions ?? "");
    setPatientInstructions(row.patient_instructions ?? "");
    setEmailApptState("idle");
    setWaCopied(false);
    setActionError(null);
    if (row.status === "New") updateStatus(row.id, "Viewed");
  }

  async function saveConfirmation() {
    if (!selected) return;
    setSavingConfirmation(true);
    setActionError(null);
    const updates = {
      confirmed_date: confirmedDate || null,
      confirmed_time_slot: confirmedTimeSlot || null,
      confirmed_address: confirmedAddress || null,
      confirmed_test_package: confirmedTestPackage || null,
      fasting_instructions: fastingInstructions || null,
      patient_instructions: patientInstructions || null,
    };
    const { error } = await supabase.from("home_collection_requests").update(updates).eq("id", selected.id);
    if (error) {
      setActionError("Appointment details were not saved. Please try again.");
      setSavingConfirmation(false);
      return;
    }
    setRows((prev) => prev.map((r) => r.id === selected.id ? { ...r, ...updates } : r));
    setSelected((s) => s ? { ...s, ...updates } : s);
    setSavingConfirmation(false);
  }

  function buildApptWhatsApp() {
    if (!selected) return "";
    const lines: string[] = [
      `Hello ${selected.full_name}, your home sample collection appointment at Nova Diagnostics has been confirmed.`,
      "",
    ];
    if (confirmedDate) lines.push(`📅 Date: ${formatDateOnly(confirmedDate, { day: "numeric", month: "long", year: "numeric" })}`);
    if (confirmedTimeSlot) lines.push(`🕐 Time: ${confirmedTimeSlot}`);
    if (confirmedAddress) lines.push(`📍 Address: ${confirmedAddress}`);
    if (confirmedTestPackage) lines.push(`🔬 Tests: ${confirmedTestPackage}`);
    if (fastingInstructions) lines.push(`⚠️ Fasting: ${fastingInstructions}`);
    if (patientInstructions) lines.push(`ℹ️ Note: ${patientInstructions}`);
    lines.push("", "Please be available 10 minutes before your scheduled time.", "", "Nova Diagnostics", "+91 8433706778");
    return lines.join("\n");
  }

  async function copyWaAppt() {
    await navigator.clipboard.writeText(buildApptWhatsApp());
    setWaCopied(true);
    setTimeout(() => setWaCopied(false), 3000);
  }

  async function sendApptEmail() {
    if (!selected?.email) return;
    if (!confirmedDate || !confirmedTimeSlot) {
      setActionError("Add the appointment date and time slot before emailing the patient.");
      return;
    }
    setActionError(null);
    setEmailApptState("sending");
    const updates = {
      confirmed_date: confirmedDate || null,
      confirmed_time_slot: confirmedTimeSlot || null,
      confirmed_address: confirmedAddress || null,
      confirmed_test_package: confirmedTestPackage || null,
      fasting_instructions: fastingInstructions || null,
      patient_instructions: patientInstructions || null,
    };
    const { error: saveError } = await supabase.from("home_collection_requests").update(updates).eq("id", selected.id);
    if (saveError) {
      setEmailApptState("idle");
      setActionError("Appointment details couldn't be saved, so no email was sent. Please try again.");
      return;
    }
    setRows((prev) => prev.map((r) => r.id === selected.id ? { ...r, ...updates } : r));
    setSelected((s) => s ? { ...s, ...updates } : s);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch(`${SUPABASE_URL}/functions/v1/send-home-collection-email`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${session?.access_token}`,
        },
        body: JSON.stringify({ requestId: selected.id }),
      });
      const data = await res.json();
      if (data.success) {
        setEmailApptState("sent");
        setSelected((s) => s ? { ...s, appointment_email_sent_at: new Date().toISOString() } : s);
        setTimeout(() => setEmailApptState("idle"), 6000);
      } else {
        setEmailApptState("error");
        setTimeout(() => setEmailApptState("idle"), 6000);
      }
    } catch {
      setEmailApptState("error");
      setTimeout(() => setEmailApptState("idle"), 6000);
    }
  }

  async function deleteRow(id: string, e: React.MouseEvent) {
    e.stopPropagation();
    if (!confirm("Delete this home collection request permanently? This cannot be undone.")) return;
    setDeletingId(id);
    const { error } = await supabase.from("home_collection_requests").delete().eq("id", id);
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
      r.area_location.toLowerCase().includes(q) ||
      (r.test_package_required ?? "").toLowerCase().includes(q)
    );
  });

  const renderPanelContent = () => {
    if (!selected) return null;
    return (
      <div className="space-y-4 text-sm">
        <InlineAlert message={actionError} onDismiss={() => setActionError(null)} />
        <div className="flex gap-2">
          <a href={`tel:${selected.mobile}`} className="btn-secondary flex-1 justify-center gap-1.5 text-xs">
            <Phone className="size-3.5" /> Call
          </a>
          <a
            href={`https://wa.me/91${selected.mobile.replace(/\D/g, "").slice(-10)}`}
            target="_blank" rel="noopener noreferrer"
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
          <div className="grid grid-cols-[6rem_1fr] gap-1">
            <dt className="font-semibold text-slate-500">Area</dt>
            <dd className="text-slate-700">{selected.area_location}</dd>
          </div>
          {selected.preferred_date ? (
            <div className="grid grid-cols-[6rem_1fr] gap-1">
              <dt className="font-semibold text-slate-500">Pref. Date</dt>
              <dd className="text-slate-700">{formatDateOnly(selected.preferred_date)}</dd>
            </div>
          ) : null}
          {selected.preferred_time_slot ? (
            <div className="grid grid-cols-[6rem_1fr] gap-1">
              <dt className="font-semibold text-slate-500">Pref. Time</dt>
              <dd className="text-slate-700">{selected.preferred_time_slot}</dd>
            </div>
          ) : null}
          {selected.test_package_required ? (
            <div className="grid grid-cols-[6rem_1fr] gap-1">
              <dt className="font-semibold text-slate-500">Tests</dt>
              <dd className="text-slate-700">{selected.test_package_required}</dd>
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

        {selected.prescription_file_path ? (
          <div>
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">Prescription file</p>
            {signedUrl ? (
              <a href={signedUrl} target="_blank" rel="noopener noreferrer" className="btn-secondary w-full justify-center gap-1.5 text-xs">
                <ExternalLink className="size-3.5" /> Open file
              </a>
            ) : (
              <button onClick={() => getSignedUrl(selected.prescription_file_path!)} disabled={loadingUrl} className="btn-secondary w-full justify-center gap-1.5 text-xs disabled:opacity-60">
                <FileText className="size-3.5" />
                {loadingUrl ? "Loading…" : "View prescription"}
              </button>
            )}
          </div>
        ) : null}

        <div className="space-y-3 rounded-[8px] border border-slate-200 bg-slate-50/60 p-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Appointment Details</p>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-0.5 block text-xs text-slate-500">Date</label>
              <input type="date" className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-teal-400 focus:ring-2 focus:ring-teal-100" value={confirmedDate} onChange={(e) => setConfirmedDate(e.target.value)} />
            </div>
            <div>
              <label className="mb-0.5 block text-xs text-slate-500">Time Slot</label>
              <input type="text" className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-teal-400 focus:ring-2 focus:ring-teal-100" placeholder="e.g. 7:00–8:00 AM" value={confirmedTimeSlot} onChange={(e) => setConfirmedTimeSlot(e.target.value)} />
            </div>
          </div>
          <div>
            <label className="mb-0.5 block text-xs text-slate-500">Collection Address</label>
            <textarea className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-teal-400 focus:ring-2 focus:ring-teal-100" rows={2} placeholder="Full address for phlebotomist…" value={confirmedAddress} onChange={(e) => setConfirmedAddress(e.target.value)} />
          </div>
          <div>
            <label className="mb-0.5 block text-xs text-slate-500">Tests / Package</label>
            <input type="text" className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-teal-400 focus:ring-2 focus:ring-teal-100" placeholder="e.g. CBC, LFT, Blood Sugar" value={confirmedTestPackage} onChange={(e) => setConfirmedTestPackage(e.target.value)} />
          </div>
          <div>
            <label className="mb-0.5 block text-xs text-slate-500">Fasting Instructions</label>
            <input type="text" className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-teal-400 focus:ring-2 focus:ring-teal-100" placeholder="e.g. 8 hours fasting required" value={fastingInstructions} onChange={(e) => setFastingInstructions(e.target.value)} />
          </div>
          <div>
            <label className="mb-0.5 block text-xs text-slate-500">Additional Instructions</label>
            <textarea className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-teal-400 focus:ring-2 focus:ring-teal-100" rows={2} placeholder="Any other notes for patient…" value={patientInstructions} onChange={(e) => setPatientInstructions(e.target.value)} />
          </div>
          <button onClick={saveConfirmation} disabled={savingConfirmation} className="btn-primary w-full text-xs disabled:opacity-60">
            {savingConfirmation ? "Saving…" : "Save Confirmation Details"}
          </button>
          <button onClick={copyWaAppt} className="flex w-full items-center justify-center gap-1.5 rounded-[8px] border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100">
            {waCopied ? <CheckCircle className="size-3.5" /> : <Copy className="size-3.5" />}
            {waCopied ? "Copied!" : "Copy WhatsApp Appointment Message"}
          </button>
          {selected.email ? (
            <div>
              <button
                onClick={sendApptEmail}
                disabled={emailApptState === "sending" || emailApptState === "sent"}
                className={`flex w-full items-center justify-center gap-1.5 rounded-[8px] border px-3 py-2 text-xs font-semibold disabled:opacity-60 ${
                  emailApptState === "sent" ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                  : emailApptState === "error" ? "border-rose-200 bg-rose-50 text-rose-600"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                {emailApptState === "sending" ? <><span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-slate-300 border-t-slate-600" /> Sending…</>
                : emailApptState === "sent" ? <><CheckCircle className="size-3.5" /> Email Sent!</>
                : emailApptState === "error" ? <><AlertTriangle className="size-3.5" /> Failed — Try Again</>
                : <><Mail className="size-3.5" /> Send Appointment Details via Email</>}
              </button>
              {selected.appointment_email_sent_at && (
                <p className="mt-1 text-center text-xs text-slate-400">
                  Last sent {formatDateTimeIST(selected.appointment_email_sent_at)}
                </p>
              )}
            </div>
          ) : (
            <p className="text-center text-xs text-slate-400">No email on file — email not available.</p>
          )}
        </div>

        <div>
          <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">Update status</p>
          <div className="flex flex-wrap gap-1.5">
            {STATUSES.map((s) => (
              <button key={s} onClick={() => updateStatus(selected.id, s)} className={`rounded-full px-2.5 py-0.5 text-xs font-semibold transition-opacity ${STATUS_CHIP[s]} ${selected.status === s ? "ring-2 ring-offset-1 ring-teal-400" : "opacity-60 hover:opacity-100"}`}>
                {s}
              </button>
            ))}
          </div>
        </div>

        <div>
          <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">Staff notes</p>
          <textarea className="w-full rounded-lg border border-slate-200 p-2 text-xs outline-none focus:border-teal-400 focus:ring-1 focus:ring-teal-400" rows={4} placeholder="Internal notes…" value={notes} onChange={(e) => setNotes(e.target.value)} />
          <button onClick={saveNotes} disabled={saving} className="btn-primary mt-1.5 w-full text-xs disabled:opacity-60">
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
        <h1 className="text-2xl font-semibold text-slate-950">Home Collections</h1>
        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-500">{rows.length}</span>
      </div>

      <InlineAlert message={loadError} />
      <InlineAlert message={actionError} onDismiss={() => setActionError(null)} />

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
        <input
          className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm outline-none focus:border-teal-400 focus:ring-1 focus:ring-teal-400"
          placeholder="Search by name, mobile, or area…"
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
              <div className="mt-0.5 flex items-center gap-1 text-xs text-slate-500">
                <MapPin className="size-3" /><span>{selected.area_location}</span>
              </div>
              <span className={`mt-1 inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_CHIP[selected.status] ?? STATUS_CHIP.Viewed}`}>
                <span className="mr-1 inline-block size-1.5 rounded-full bg-current" />{selected.status}
              </span>
            </div>
            <button onClick={() => setSelected(null)} aria-label="Close detail" className="ml-3 shrink-0 rounded-full p-2 text-slate-400 hover:bg-slate-100">
              <X className="size-5" aria-hidden="true" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto px-4 py-4">{renderPanelContent()}</div>
        </div>
      )}

      <div className="flex gap-5">
        {/* List */}
        <div className="card-premium min-w-0 flex-1 overflow-hidden">
          {filtered.length === 0 ? (
            <div className="flex flex-col items-center gap-3 px-5 py-12 text-center">
              <Home className="size-8 text-slate-200" />
              <p className="text-sm text-slate-400">No home collection requests found.</p>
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
                    className={`flex items-center hover:bg-slate-50 transition-colors ${
                      isSelected ? "border-l-2 border-[#061A33] bg-[#061A33]/5"
                      : r.status === "New" ? "border-l-2 border-sky-400 bg-sky-50/40"
                      : "border-l-2 border-transparent"
                    }`}
                  >
                    {/* Clickable row area */}
                    <button onClick={() => openDetail(r)} className="min-w-0 flex-1 px-5 py-3.5 text-left">
                      <div className="flex items-start gap-3">
                        <div className={`flex size-9 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${r.status === "New" ? "bg-sky-100 text-sky-700" : "bg-slate-100 text-slate-600"}`}>
                          {initial}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="truncate font-medium text-slate-950">{r.full_name}</p>
                            <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_CHIP[r.status] ?? STATUS_CHIP.Viewed}`}>
                              <span className="mr-1 inline-block size-1.5 rounded-full bg-current" />{r.status}
                            </span>
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                            <span>{r.mobile}</span>
                            {r.area_location && <span className="flex items-center gap-0.5"><MapPin className="size-3" />{r.area_location}</span>}
                            {r.preferred_date && <span className="flex items-center gap-0.5"><Calendar className="size-3" />{formatDateOnly(r.preferred_date, { day: "numeric", month: "short" })}</span>}
                            <span>{date}</span>
                          </div>
                          {r.test_package_required ? <p className="mt-0.5 truncate text-xs text-slate-400">{r.test_package_required}</p> : null}
                        </div>
                      </div>
                    </button>
                    {/* Inline delete — admin only */}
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

        {/* Desktop detail panel */}
        {selected ? (
          <div className="card-premium sticky top-0 hidden max-h-[calc(100vh-4.5rem)] w-80 shrink-0 flex-col overflow-hidden self-start lg:flex xl:w-96">
            <div className="shrink-0 flex items-start justify-between border-b border-slate-100 px-5 py-4">
              <div className="min-w-0">
                <p className="truncate font-semibold text-slate-950">{selected.full_name}</p>
                <div className="mt-1 flex items-center gap-1 text-xs text-slate-500">
                  <MapPin className="size-3" /><span>{selected.area_location}</span>
                </div>
                <span className={`mt-1 inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_CHIP[selected.status] ?? STATUS_CHIP.Viewed}`}>
                  <span className="mr-1 inline-block size-1.5 rounded-full bg-current" />{selected.status}
                </span>
              </div>
              <button onClick={() => setSelected(null)} aria-label="Close detail" className="ml-3 shrink-0 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600">
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{renderPanelContent()}</div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
