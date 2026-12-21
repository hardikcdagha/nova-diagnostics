"use client";

import { useState } from "react";
import { CalendarCheck, Copy, Mail, MessageCircle } from "lucide-react";
import { Alert, Button, Field, Input, Textarea, describedBy, useFeedback } from "@/components/ds";
import type { QueueHelpers } from "@/components/admin/RequestQueue";
import { useStaff } from "@/components/admin/AdminLayoutShell";
import { inr } from "@/lib/booking";
import { siteConfig, hoursForDate } from "@/config/site";
import { formatDateOnly, formatDateTimeIST } from "@/lib/format";
import { displayName, todayIST, whatsappLink } from "@/lib/staff";
import { staffSupabase as supabase } from "@/lib/supabase/staffClient";
import type { HomeCollectionRequest } from "@/lib/supabase/types";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

type Appt = {
  confirmed_date: string;
  confirmed_time_slot: string;
  confirmed_address: string;
  confirmed_test_package: string;
  fasting_instructions: string;
  patient_instructions: string;
};

function fromRow(row: HomeCollectionRequest): Appt {
  return {
    confirmed_date: row.confirmed_date ?? row.preferred_date ?? "",
    confirmed_time_slot: row.confirmed_time_slot ?? row.preferred_time_slot ?? "",
    confirmed_address: row.confirmed_address ?? row.full_address ?? "",
    confirmed_test_package: row.confirmed_test_package ?? row.test_package_required ?? "",
    fasting_instructions: row.fasting_instructions ?? "",
    patient_instructions: row.patient_instructions ?? "",
  };
}

function toPatch(a: Appt) {
  return {
    confirmed_date: a.confirmed_date || null,
    confirmed_time_slot: a.confirmed_time_slot.trim() || null,
    confirmed_address: a.confirmed_address.trim() || null,
    confirmed_test_package: a.confirmed_test_package.trim() || null,
    fasting_instructions: a.fasting_instructions.trim() || null,
    patient_instructions: a.patient_instructions.trim() || null,
  };
}

export function hasAppointment(row: HomeCollectionRequest) {
  return Boolean(row.confirmed_date && row.confirmed_time_slot && row.confirmed_address);
}

/** Why a home collection needs attention in the list, if it does. */
export function appointmentAttention(row: HomeCollectionRequest) {
  if (row.status === "Confirmed" && !hasAppointment(row)) return "Marked confirmed, but no date, time or address";
  if ((row.status === "Confirmed" || row.status === "Sample Collected") && row.confirmed_date && row.confirmed_date < todayIST())
    return row.status === "Confirmed" ? "Appointment date has passed. Was the sample collected?" : "Collected. Close when the report is sent";
  return null;
}

function whatsappText(row: HomeCollectionRequest, a: Appt) {
  const lines = [`Hello ${displayName(row.full_name)}, your ${row.visit_mode === "lab" ? "lab visit" : "home sample collection"} with Nova Diagnostics is confirmed.`, ""];
  if (a.confirmed_date) lines.push(`Date: ${formatDateOnly(a.confirmed_date, { weekday: "long", day: "numeric", month: "long" })}`);
  if (a.confirmed_time_slot) lines.push(`Time: ${a.confirmed_time_slot}`);
  if (a.confirmed_address) lines.push(`Address: ${a.confirmed_address}`);
  if (a.confirmed_test_package) lines.push(`Tests: ${a.confirmed_test_package}`);
  const quote = row.booking_quote;
  if (quote?.total != null && a.confirmed_test_package.trim() === row.test_package_required) {
    lines.push(`Estimated total: ${inr(quote.total)}${quote.discount ? " (includes " + inr(quote.discount) + " off)" : ""}`);
  }
  if (a.fasting_instructions) lines.push(`Fasting: ${a.fasting_instructions}`);
  if (a.patient_instructions) lines.push(`Note: ${a.patient_instructions}`);
  lines.push("", "Please keep your prescription and ID ready.", "", "Nova Diagnostics", siteConfig.displayPhone);
  return lines.join("\n");
}

export function AppointmentPanel({ row, helpers }: { row: HomeCollectionRequest; helpers: QueueHelpers<HomeCollectionRequest> }) {
  const { toast } = useFeedback();
  const { refreshCounts } = useStaff();
  const [a, setA] = useState<Appt>(() => fromRow(row));
  const [errors, setErrors] = useState<Partial<Record<keyof Appt, string>>>({});
  const contact=row.online_reference?row.booking_contact_email:row.email;
  const [saving, setSaving] = useState<"confirm" | "save" | null>(null);
  const [sending, setSending] = useState(false);
  const [sentAt, setSentAt] = useState(row.appointment_email_sent_at);
  const confirmed = row.status === "Confirmed" && hasAppointment(row);
  const today = todayIST();

  const set = (key: keyof Appt, value: string) => {
    setA((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key]: undefined }));
  };

  const validate = () => {
    const found: Partial<Record<keyof Appt, string>> = {};
    if (!a.confirmed_date) found.confirmed_date = "Choose the visit date.";
    else if (a.confirmed_date < today && row.confirmed_date !== a.confirmed_date) found.confirmed_date = "The date is in the past.";
    if (!a.confirmed_time_slot.trim()) found.confirmed_time_slot = "Choose a time slot.";
    else if (!row.window_id && !hoursForDate(a.confirmed_date, row.visit_mode === "lab" ? "lab" : "home").includes(a.confirmed_time_slot)) found.confirmed_time_slot = "Choose a listed time during opening hours.";
    if (!a.confirmed_address.trim()) found.confirmed_address = "Add the full collection address.";
    setErrors(found);
    const first = Object.keys(found)[0];
    if (first) document.getElementById(`appt-${first}`)?.focus();
    return !first;
  };

  const confirmAppointment = async () => {
    if (!validate()) return;
    setSaving("confirm");
    const ok = await helpers.update({ ...toPatch(a), status: "Confirmed" } as Partial<HomeCollectionRequest>);
    setSaving(null);
    if (ok) {
      refreshCounts();
      toast({ tone: "success", title: "Appointment confirmed", description: `${formatDateOnly(a.confirmed_date)} · ${a.confirmed_time_slot}` });
    }
  };

  const saveOnly = async () => {
    setSaving("save");
    const ok = await helpers.update(toPatch(a) as Partial<HomeCollectionRequest>);
    setSaving(null);
    if (ok) toast({ tone: "success", title: "Details saved" });
  };

  const sendEmail = async () => {
    if (!contact) return;
    if (!validate()) return;
    setSending(true);
    const saved = await helpers.update(toPatch(a) as Partial<HomeCollectionRequest>);
    if (!saved) {
      setSending(false);
      return;
    }
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const res = await fetch(`${process.env.NEXT_PUBLIC_CRM_BUILD === "1" ? "" : SUPABASE_URL}/functions/v1/send-home-collection-email`, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${session?.access_token}` },
        body: JSON.stringify({ requestId: row.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.success) {
        const at = new Date().toISOString();
        setSentAt(at);
        helpers.patch({ appointment_email_sent_at: at } as Partial<HomeCollectionRequest>);
        toast({ tone: "success", title: "Email sent", description: `Appointment details sent to ${contact}` });
      } else {
        toast({ tone: "danger", title: "Email not sent", description: "The appointment is saved. Try sending again, or use WhatsApp." });
      }
    } catch {
      toast({ tone: "danger", title: "Email not sent", description: "Check your connection and try again." });
    } finally {
      setSending(false);
    }
  };

  const copyWhatsApp = async () => {
    try {
      await navigator.clipboard.writeText(whatsappText(row, fromRow(row)));
      toast({ tone: "success", title: "Message copied", description: "Paste it into WhatsApp." });
    } catch {
      toast({ tone: "danger", title: "Couldn't copy", description: "Use Open in WhatsApp instead." });
    }
  };

  const wa = whatsappLink(row.mobile, whatsappText(row, fromRow(row)));
  const saved = fromRow(row);
  const dirty = (Object.keys(saved) as Array<keyof Appt>).some((k) => saved[k].trim() !== a[k].trim());
  const attention = appointmentAttention(row);

  return (
    <section className="rounded-lg border border-line bg-canvas p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-fg">Appointment</h3>
        {confirmed ? (
          <span className="text-xs font-medium text-success">
            Confirmed for {formatDateOnly(row.confirmed_date)}, {row.confirmed_time_slot}
          </span>
        ) : null}
      </div>

      {attention ? (
        <Alert tone="warning" className="mt-3">
          {attention}
        </Alert>
      ) : null}

      <div className="mt-4 grid gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="appt-confirmed_date" label="Date" required error={errors.confirmed_date}>
            <Input
              id="appt-confirmed_date"
              readOnly={!!row.window_id}
              type="date"
              min={today}
              value={a.confirmed_date}
              onChange={(e) => set("confirmed_date", e.target.value)}
              aria-invalid={errors.confirmed_date ? true : undefined}
              aria-describedby={describedBy("appt-confirmed_date", { error: errors.confirmed_date })}
            />
          </Field>
          <Field id="appt-confirmed_time_slot" label="Time slot" required error={errors.confirmed_time_slot}>
            <Input
              readOnly={!!row.window_id}
              id="appt-confirmed_time_slot"
              list="appt-slots"
              value={a.confirmed_time_slot}
              onChange={(e) => set("confirmed_time_slot", e.target.value)}
              placeholder={row.preferred_time_slot ? `Asked for: ${row.preferred_time_slot}` : "8:00 am to 9:00 am"}
              aria-invalid={errors.confirmed_time_slot ? true : undefined}
              aria-describedby={describedBy("appt-confirmed_time_slot", { error: errors.confirmed_time_slot })}
            />
            <datalist id="appt-slots">
              {hoursForDate(a.confirmed_date, row.visit_mode === "lab" ? "lab" : "home").map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </Field>
        </div>
        <Field id="appt-confirmed_address" label={row.visit_mode === "lab" ? "Lab address" : "Collection address"} required error={errors.confirmed_address}>
          <Textarea
            id="appt-confirmed_address"
            readOnly={row.visit_mode === "lab"}
            rows={2}
            value={a.confirmed_address}
            onChange={(e) => set("confirmed_address", e.target.value)}
            placeholder={`Flat, building, street. Area given: ${row.area_location}`}
            aria-invalid={errors.confirmed_address ? true : undefined}
            aria-describedby={describedBy("appt-confirmed_address", { error: errors.confirmed_address })}
          />
        </Field>
        <Field id="appt-confirmed_test_package" label="Tests">
          <Input id="appt-confirmed_test_package" value={a.confirmed_test_package} onChange={(e) => set("confirmed_test_package", e.target.value)} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="appt-fasting_instructions" label="Fasting">
            <Input
              id="appt-fasting_instructions"
              value={a.fasting_instructions}
              onChange={(e) => set("fasting_instructions", e.target.value)}
              placeholder="e.g. 10 to 12 hours"
            />
          </Field>
          <Field id="appt-patient_instructions" label="Note for patient">
            <Input id="appt-patient_instructions" value={a.patient_instructions} onChange={(e) => set("patient_instructions", e.target.value)} />
          </Field>
        </div>
      </div>

      <div className="mt-5 flex flex-wrap gap-2">
        <Button icon={<CalendarCheck />} loading={saving === "confirm"} onClick={() => void confirmAppointment()} className="flex-1">
          {confirmed ? "Update appointment" : "Confirm appointment"}
        </Button>
        <Button variant="secondary" loading={saving === "save"} onClick={() => void saveOnly()}>
          Save details only
        </Button>
      </div>

      <div className="mt-4 border-t border-line pt-4">
        <p className="text-xs font-semibold uppercase tracking-[0.1em] text-fg-subtle">Tell the patient</p>
        {hasAppointment(row) && dirty ? (
          <p className="mt-2 text-sm text-warning">You have unsaved changes. Update the appointment first, so the patient gets the latest details.</p>
        ) : hasAppointment(row) ? (
          <>
            <div className="mt-2 flex flex-wrap gap-2">
              {wa ? (
                <Button href={wa} variant="secondary" size="sm" icon={<MessageCircle />}>
                  Open in WhatsApp
                </Button>
              ) : null}
              <Button variant="secondary" size="sm" icon={<Copy />} onClick={() => void copyWhatsApp()}>
                Copy message
              </Button>
              {contact ? (
                <Button variant="secondary" size="sm" icon={<Mail />} loading={sending} onClick={() => void sendEmail()}>
                  Email details
                </Button>
              ) : null}
            </div>
            <p className="mt-2 text-xs text-fg-subtle">
              {contact ? (sentAt ? `Email last sent ${formatDateTimeIST(sentAt)}.` : "No email sent yet.") : "No email on file, so use WhatsApp."}
            </p>
          </>
        ) : (
          <p className="mt-2 text-sm text-fg-subtle">Confirm the date, time and address first. Then you can send the details by WhatsApp or email.</p>
        )}
      </div>
    </section>
  );
}
