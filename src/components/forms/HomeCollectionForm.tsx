"use client";

import { type FormEvent, useEffect, useState } from "react";
import { CalendarCheck } from "lucide-react";
import { PatientSelect } from "@/components/forms/PatientSelect";
import { Alert, Button, Checkbox, Field, Input, Textarea, describedBy } from "@/components/ds";
import { siteConfig } from "@/config/site";
import { isValidIndianMobile } from "@/lib/utils";
import { FileDrop } from "./FileDrop";
import { FormSuccess } from "./FormSuccess";
import { useFieldErrors } from "./useFieldErrors";

const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB

type FormState = {
  name: string;
  mobile: string;
  email: string;
  area: string;
  preferredDate: string;
  preferredTime: string;
  testRequired: string;
  notes: string;
  consent: boolean;
};

type FieldKey = "name" | "mobile" | "email" | "area" | "preferredDate" | "file" | "consent";

const initialState: FormState = {
  name: "",
  mobile: "",
  email: "",
  area: "",
  preferredDate: "",
  preferredTime: "Morning",
  testRequired: "",
  notes: "",
  consent: false,
};

const ids: Record<FieldKey | "preferredTime" | "testRequired" | "notes", string> = {
  name: "hc-name",
  mobile: "hc-mobile",
  email: "hc-email",
  area: "hc-area",
  preferredDate: "hc-date",
  preferredTime: "hc-time",
  testRequired: "hc-test",
  notes: "hc-notes",
  file: "hc-file",
  consent: "hc-consent",
};

/** Today's date in India (YYYY-MM-DD), so past dates can't be picked. */
function todayInIST() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

export function HomeCollectionForm() {
  const [form, setForm] = useState(initialState);
  const [file, setFile] = useState<File | null>(null);
  const [submitError, setSubmitError] = useState("");
  const [success, setSuccess] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [minDate, setMinDate] = useState("");
  const { errors, check, clear, setErrors } = useFieldErrors<FieldKey>((k) => ids[k]);

  useEffect(() => {
    const picked = new URLSearchParams(window.location.search).get("test")?.trim().slice(0, 120);
    void (async () => {
      await Promise.resolve();
      setMinDate(todayInIST());
      if (picked) setForm((f) => (f.testRequired ? f : { ...f, testRequired: picked }));
    })();
  }, []);

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((f) => ({ ...f, [key]: value }));
    if (key in ids) clear(key as FieldKey);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitError("");

    const found: Partial<Record<FieldKey, string>> = {};
    if (!form.name.trim()) found.name = "Enter the patient's full name.";
    if (!isValidIndianMobile(form.mobile)) found.mobile = "Enter a 10-digit Indian mobile number.";
    if (form.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) found.email = "Enter a valid email address, or leave it blank.";
    if (!form.area.trim()) found.area = "Enter your area so we can plan the visit.";
    if (form.preferredDate && minDate && form.preferredDate < minDate) found.preferredDate = "Choose today or a later date.";
    if (errors.file) found.file = errors.file;
    if (!form.consent) found.consent = "Please tick this box so the lab can contact you.";
    if (!check(found, ["name", "mobile", "email", "area", "preferredDate", "file", "consent"])) return;

    setSubmitting(true);
    try {
      const { supabase } = await import("@/lib/supabase/client");
      let prescriptionFilePath: string | null = null;

      if (file) {
        const ext = file.name.split(".").pop() ?? "bin";
        const mobile = form.mobile.replace(/\D/g, "").slice(-10);
        const fileName = `${Date.now()}_${mobile}.${ext}`;
        const { data: uploadData, error: uploadError } = await supabase.storage
          .from("home-collection-prescriptions")
          .upload(fileName, file, { contentType: file.type, upsert: false });

        if (uploadError) {
          console.error("[HomeCollectionForm] upload failed:", uploadError.message);
          throw uploadError;
        }
        prescriptionFilePath = uploadData.path;
      }

      const { error: insertError } = await supabase.from("home_collection_requests").insert({
        full_name: form.name.trim(),
        mobile: form.mobile.replace(/\D/g, "").slice(-10),
        email: form.email.trim().toLowerCase() || null,
        area_location: form.area.trim(),
        preferred_date: form.preferredDate || null,
        preferred_time_slot: form.preferredTime,
        test_package_required: form.testRequired.trim() || null,
        notes: form.notes.trim() || null,
        prescription_file_path: prescriptionFilePath,
      });

      if (insertError) {
        console.error("[HomeCollectionForm] insert failed:", insertError.code, insertError.message);
        if (prescriptionFilePath) {
          await supabase.storage.from("home-collection-prescriptions").remove([prescriptionFilePath]);
        }
        throw insertError;
      }

      setSuccess(true);
      setFile(null);
      setForm(initialState);
    } catch {
      setSubmitError(`We couldn't send your request. Please try again, or call ${siteConfig.displayPhone}.`);
    } finally {
      setSubmitting(false);
    }
  }

  if (success) {
    return (
      <FormSuccess title="Home collection requested" onReset={() => setSuccess(false)} resetLabel="Book for someone else">
        Thank you. The lab team will call or WhatsApp you to confirm the time, address and any fasting instructions.
      </FormSuccess>
    );
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5 rounded-lg border border-line bg-surface p-6 shadow-xs sm:p-8">
      <div className="grid gap-5 sm:grid-cols-2">
        <Field id={ids.name} label="Patient's full name" error={errors.name} required>
          <Input
            id={ids.name}
            value={form.name}
            onChange={(e) => update("name", e.target.value)}
            autoComplete="name"
            aria-invalid={errors.name ? true : undefined}
            aria-describedby={describedBy(ids.name, { error: errors.name })}
          />
        </Field>
        <Field id={ids.mobile} label="Mobile number" error={errors.mobile} required>
          <Input
            id={ids.mobile}
            value={form.mobile}
            onChange={(e) => update("mobile", e.target.value)}
            placeholder="98765 43210"
            autoComplete="tel-national"
            inputMode="tel"
            aria-invalid={errors.mobile ? true : undefined}
            aria-describedby={describedBy(ids.mobile, { error: errors.mobile })}
          />
        </Field>
      </div>

      <Field id={ids.email} label="Email" optional hint="We'll email your appointment confirmation." error={errors.email}>
        <Input
          id={ids.email}
          type="email"
          value={form.email}
          onChange={(e) => update("email", e.target.value)}
          placeholder="you@example.com"
          autoComplete="email"
          inputMode="email"
          aria-invalid={errors.email ? true : undefined}
          aria-describedby={describedBy(ids.email, { hint: true, error: errors.email })}
        />
      </Field>

      <Field id={ids.area} label="Area" error={errors.area} required>
        <Input
          id={ids.area}
          value={form.area}
          onChange={(e) => update("area", e.target.value)}
          placeholder="e.g. Sector 17, Vashi"
          autoComplete="address-level3"
          aria-invalid={errors.area ? true : undefined}
          aria-describedby={describedBy(ids.area, { error: errors.area })}
        />
      </Field>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field id={ids.preferredDate} label="Preferred date" optional error={errors.preferredDate}>
          <Input
            id={ids.preferredDate}
            type="date"
            min={minDate || undefined}
            value={form.preferredDate}
            onChange={(e) => update("preferredDate", e.target.value)}
            aria-invalid={errors.preferredDate ? true : undefined}
            aria-describedby={describedBy(ids.preferredDate, { error: errors.preferredDate })}
          />
        </Field>
        <Field id={ids.preferredTime} label="Preferred time">
          <PatientSelect id={ids.preferredTime} value={form.preferredTime} onChange={value => update("preferredTime", value)}
            options={["Morning", "Afternoon", "Evening", "As available"]} />
        </Field>
      </div>

      <Field id={ids.testRequired} label="Tests or package" optional hint="Not sure? Upload the prescription below instead.">
        <Input
          id={ids.testRequired}
          value={form.testRequired}
          onChange={(e) => update("testRequired", e.target.value)}
          placeholder="e.g. CBC, Thyroid Profile"
          aria-describedby={describedBy(ids.testRequired, { hint: true })}
        />
      </Field>

      <details className="nova-notes" open={errors.file ? true : undefined}>
        <summary>{file ? "View attached prescription" : "Attach a prescription (optional)"}</summary>
        <Field id={ids.file} label="Prescription" optional error={errors.file}>
          <FileDrop
            id={ids.file}
            file={file}
            onChange={(f) => {
              setFile(f);
              clear("file");
            }}
            error={errors.file}
            onError={(message) => setErrors((prev) => ({ ...prev, file: message || undefined }))}
            maxBytes={MAX_FILE_BYTES}
          />
        </Field>
        {errors.file && (
          <button type="button" className="min-h-11 text-sm font-semibold text-accent" onClick={() => clear("file")}>
            Continue without a file
          </button>
        )}
      </details>

      <Field id={ids.notes} label="Notes for the collector" optional>
        <Textarea
          id={ids.notes}
          value={form.notes}
          onChange={(e) => update("notes", e.target.value)}
          placeholder="Landmark, building access, patient's age, anything else"
          rows={3}
        />
      </Field>

      <div>
        <p className="mb-2 text-sm text-fg-subtle">Nova sends your collection details and any uploaded prescription to authorised lab staff through WhatsApp.</p>
        <Checkbox
          id={ids.consent}
          checked={form.consent}
          onChange={(e) => update("consent", e.target.checked)}
          aria-invalid={errors.consent ? true : undefined}
          aria-describedby={errors.consent ? `${ids.consent}-error` : undefined}
          label="Nova Diagnostics may contact me to schedule this collection."
        />
        {errors.consent ? (
          <p id={`${ids.consent}-error`} className="mt-1.5 pl-[1.875rem] text-sm font-medium text-danger">
            {errors.consent}
          </p>
        ) : null}
      </div>

      {submitError ? <Alert tone="danger">{submitError}</Alert> : null}
      <Button type="submit" size="lg" block loading={submitting} icon={<CalendarCheck />}>
        {submitting ? "Sending…" : "Request home collection"}
      </Button>
    </form>
  );
}
