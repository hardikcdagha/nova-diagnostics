"use client";

import { type FormEvent, useState } from "react";
import { MessageCircle, Send, ShieldCheck } from "lucide-react";
import { Alert, Button, Checkbox, Field, Input, Textarea, describedBy } from "@/components/ds";
import { siteConfig } from "@/config/site";
import { cn, getWhatsappUrl, isValidIndianMobile } from "@/lib/utils";
import { FileDrop } from "./FileDrop";
import { FormSuccess } from "./FormSuccess";
import { useFieldErrors } from "./useFieldErrors";

const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
const CONTACT_METHODS = ["WhatsApp", "Phone call", "Email"] as const;

type FormState = {
  name: string;
  mobile: string;
  email: string;
  contactMethod: string;
  home: boolean;
  notes: string;
  consent: boolean;
};

type FieldKey = "file" | "name" | "mobile" | "email" | "consent";

const initialState: FormState = {
  name: "",
  mobile: "",
  email: "",
  contactMethod: "WhatsApp",
  home: false,
  notes: "",
  consent: false,
};

const ids: Record<FieldKey | "notes", string> = {
  file: "rx-file",
  name: "rx-name",
  mobile: "rx-mobile",
  email: "rx-email",
  notes: "rx-notes",
  consent: "rx-consent",
};

export function PrescriptionUploadForm() {
  const [form, setForm] = useState(initialState);
  const [file, setFile] = useState<File | null>(null);
  const [submitError, setSubmitError] = useState("");
  const [reference,setReference]=useState("");
  const [success, setSuccess] = useState(false);
  const [sentVia, setSentVia] = useState("WhatsApp");
  const [submitting, setSubmitting] = useState(false);
  const { errors, check, clear, setErrors } = useFieldErrors<FieldKey>((k) => ids[k]);

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((f) => ({ ...f, [key]: value }));
    if (key === "contactMethod") clear("email");
    if (key in ids) clear(key as FieldKey);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitError("");

    const found: Partial<Record<FieldKey, string>> = {};
    if (!file) found.file = errors.file ?? "Add a photo or PDF of your prescription.";
    if (!form.name.trim()) found.name = "Enter your full name.";
    if (!isValidIndianMobile(form.mobile)) found.mobile = "Enter a 10-digit Indian mobile number.";
    if (form.contactMethod === "Email" && !form.email.trim()) found.email = "Add your email, or choose WhatsApp or a call.";
    else if (form.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) found.email = "Enter a valid email address, or leave it blank.";
    if (!form.consent) found.consent = "Please tick this box so the lab can review your prescription.";
    if (!check(found, ["file", "name", "mobile", "email", "consent"]) || !file) return;

    setSubmitting(true);
    try {
      const { patientSupabase:supabase } = await import("@/lib/supabase/patientClient");
      const ref=crypto.randomUUID();
      const ext = file.name.split(".").pop() ?? "bin";
      const mobile = form.mobile.replace(/\D/g, "").slice(-10);
      const fileName = `${crypto.randomUUID()}.${ext}`;
      const { data: uploadData, error: uploadError } = await supabase.storage
        .from("prescriptions")
        .upload(fileName, file, { contentType: file.type, upsert: false });

      if (uploadError) {
        console.error("[PrescriptionUploadForm] upload failed:", uploadError.message);
        throw uploadError;
      }

      const { error: insertError } = await supabase.from("prescription_requests").insert({
        id:ref,
        full_name: form.name.trim(),
        mobile,
        email: form.email.trim().toLowerCase() || null,
        preferred_service: form.contactMethod,
        prescription_file_path: uploadData.path,
        notes: [form.home && "Please contact me about home collection.", form.notes.trim()].filter(Boolean).join("\n") || null,
      });

      if (insertError) {
        console.error("[PrescriptionUploadForm] insert failed:", insertError.code, insertError.message);
        await supabase.storage.from("prescriptions").remove([uploadData.path]);
        throw insertError;
      }

      setSentVia(form.contactMethod);
      setReference(ref);
      setSuccess(true);
      setFile(null);
      setForm(initialState);
    } catch {
      setSubmitError(`We couldn't upload your prescription. Please try again, or call ${siteConfig.displayPhone} for help.`);
    } finally {
      setSubmitting(false);
    }
  }

  if (success) {
    return (
      <FormSuccess title="Prescription received" onReset={() => setSuccess(false)} resetLabel="Upload another prescription">
        <strong className="block wrap-anywhere">Reference · {reference}</strong> Awaiting lab review.  The lab team will review it and contact you by {sentVia === "Email" ? "email" : sentVia === "Phone call" ? "phone" : "WhatsApp"} with
        the tests, preparation and booking options.
      </FormSuccess>
    );
  }

  return (
    <form onSubmit={submit} noValidate className="nova-rx-form">
      <div className="nova-rx-document">
        <Field id={ids.file} label="Prescription file" error={errors.file} required>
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

        <p className="nova-rx-note"><ShieldCheck size={18} aria-hidden />The lab uses your file to identify tests and arrange your booking.</p>
        <a className="nova-rx-support" href={getWhatsappUrl("Hello Nova Diagnostics, I need help with my prescription.")} target="_blank" rel="noopener noreferrer">
          <MessageCircle size={17} aria-hidden />Ask for help on WhatsApp
        </a>
      </div>
      <div className="nova-rx-details">
        <div className="grid gap-5 sm:grid-cols-2">
          <Field id={ids.name} label="Full name" error={errors.name} required>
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

        <fieldset>
          <legend className="text-sm font-medium text-fg">How should we contact you?</legend>
          <div className="nova-method">
            {CONTACT_METHODS.map((method) => {
              const active = form.contactMethod === method;
              return (
                <label
                  key={method}
                  className={cn(
                    "flex min-h-11 cursor-pointer items-center justify-center text-sm font-medium transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus",
                    active ? "bg-primary text-fg-inverse" : "text-fg-muted",
                  )}
                >
                  <input
                    type="radio"
                    name="rx-contact"
                    value={method}
                    checked={active}
                    onChange={() => update("contactMethod", method)}
                    className="sr-only"
                  />
                  {method === "Phone call" ? "Call" : method}
                </label>
              );
            })}
          </div>
        </fieldset>

        <Field id={ids.email} label="Email" optional={form.contactMethod !== "Email"} required={form.contactMethod === "Email"} error={errors.email}>
          <Input
            id={ids.email}
            type="email"
            value={form.email}
            onChange={(e) => update("email", e.target.value)}
            placeholder="you@example.com"
            autoComplete="email"
            inputMode="email"
            aria-invalid={errors.email ? true : undefined}
            aria-describedby={describedBy(ids.email, { error: errors.email })}
          />
        </Field>

        <Checkbox id="rx-home" checked={form.home} onChange={event => update("home", event.target.checked)}
          label="I’d like to arrange home collection" />
        <details className="nova-notes">
          <summary>Add a note for the lab</summary>
          <Textarea
            id={ids.notes}
            value={form.notes}
            onChange={(e) => update("notes", e.target.value)}
            aria-label="Note for the lab"
            placeholder="Questions or requests (optional)"
            rows={3}
          />
        </details>

        <div>
          <p className="mb-2 text-sm text-fg-subtle">Nova sends your prescription and request details to authorised lab staff through WhatsApp. If you prefer, bring your prescription to the lab instead.</p>
          <Checkbox
            id={ids.consent}
            checked={form.consent}
            onChange={(e) => update("consent", e.target.checked)}
            aria-invalid={errors.consent ? true : undefined}
            aria-describedby={errors.consent ? `${ids.consent}-error` : undefined}
            label="Nova Diagnostics may review my prescription and contact me about tests and booking."
          />
          {errors.consent ? (
            <p id={`${ids.consent}-error`} className="mt-1.5 pl-[1.875rem] text-sm font-medium text-danger">
              {errors.consent}
            </p>
          ) : null}
        </div>

        {submitError ? <Alert tone="danger">{submitError}</Alert> : null}
        <Button type="submit" size="lg" block loading={submitting} icon={<Send />}>
          {submitting ? "Uploading…" : "Send prescription"}
        </Button>
      </div>
    </form>
  );
}
