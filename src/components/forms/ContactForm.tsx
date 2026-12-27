"use client";

import { type FormEvent, useEffect, useState } from "react";
import {useVisit} from "@/components/VisitSelection";
import { packages } from "@/data/packages";
import { Send } from "lucide-react";
import { PatientSelect } from "@/components/forms/PatientSelect";
import { Alert, Button, Checkbox, Field, Input, Textarea, describedBy } from "@/components/ds";
import { bookingReasons, siteConfig } from "@/config/site";
import { isValidIndianMobile } from "@/lib/utils";
import { FormSuccess } from "./FormSuccess";
import { useFieldErrors } from "./useFieldErrors";

type FormState = {
  name: string;
  mobile: string;
  email: string;
  reason: string;
  message: string;
  consent: boolean;
};

type FieldKey = "name" | "mobile" | "email" | "consent";

const initialState: FormState = {
  name: "",
  mobile: "",
  email: "",
  reason: bookingReasons[0],
  message: "",
  consent: false,
};

const ids: Record<FieldKey | "reason" | "message", string> = {
  name: "contact-name",
  mobile: "contact-mobile",
  email: "contact-email",
  reason: "contact-reason",
  message: "contact-message",
  consent: "contact-consent",
};

export function ContactForm() {
  const {inquiry,setInquiry}=useVisit();
  const [form, setForm] = useState(initialState);
  const [submitError, setSubmitError] = useState("");
  const [reference,setReference]=useState("");
  const [success, setSuccess] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const { errors, check, clear } = useFieldErrors<FieldKey>((k) => ids[k]);

  useEffect(() => {
    if(!inquiry)return;
    void Promise.resolve().then(()=>{
      const message = packages.some(p => p.name === inquiry)
        ? `I’d like to book the ${inquiry}. Please confirm availability and preparation.`
        : `Please confirm the price and preparation for ${inquiry}.`;
      setForm(f => ({ ...f, reason: "Package inquiry", message }));
      setInquiry("");
    });
  }, [inquiry,setInquiry]);

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((f) => ({ ...f, [key]: value }));
    if (key in ids) clear(key as FieldKey);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitError("");

    const found: Partial<Record<FieldKey, string>> = {};
    if (!form.name.trim()) found.name = "Enter your full name.";
    if (!isValidIndianMobile(form.mobile)) found.mobile = "Enter a 10-digit Indian mobile number.";
    if (form.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) found.email = "Enter a valid email address, or leave it blank.";
    if (!form.consent) found.consent = "Please tick this box so the lab can contact you.";
    if (!check(found, ["name", "mobile", "email", "consent"])) return;

    setSubmitting(true);
    try {
      const { patientSupabase:supabase } = await import("@/lib/supabase/patientClient");
      const ref=crypto.randomUUID();
      const { error: insertError } = await supabase.from("contact_enquiries").insert({
        id:ref,
        full_name: form.name.trim(),
        mobile: form.mobile.replace(/\D/g, "").slice(-10),
        email: form.email.trim().toLowerCase() || null,
        inquiry_type: form.reason,
        message: form.message.trim() || null,
      });

      if (insertError) {
        console.error("[ContactForm] insert failed:", insertError.code, insertError.message);
        throw insertError;
      }

      setReference(ref);
      setSuccess(true);
      setForm(initialState);
    } catch {
      setSubmitError(`We couldn't send your request. Please try again, or call ${siteConfig.displayPhone}.`);
    } finally {
      setSubmitting(false);
    }
  }

  if (success) {
    return (
      <FormSuccess title="Request received" onReset={() => setSuccess(false)}>
        <strong className="block wrap-anywhere">Reference · {reference}</strong> Awaiting lab review.  The lab team will call or WhatsApp you shortly to confirm the details. For anything urgent, call us directly.
      </FormSuccess>
    );
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5 rounded-lg border border-line bg-surface p-6 shadow-xs sm:p-8">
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
      <Field id={ids.email} label="Email" optional error={errors.email}>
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
      <Field id={ids.reason} label="How can we help?">
        <PatientSelect id={ids.reason} value={form.reason} onChange={value => update("reason", value)} options={bookingReasons} />
      </Field>
      <Field id={ids.message} label="Message" optional hint="Test names, preferred date or time, or anything else we should know.">
        <Textarea
          id={ids.message}
          value={form.message}
          onChange={(e) => update("message", e.target.value)}
          aria-describedby={describedBy(ids.message, { hint: true })}
        />
      </Field>
      <div>
        <p className="mb-2 text-sm text-fg-subtle">Nova forwards this enquiry and your contact details to authorised lab staff through WhatsApp.</p>
        <Checkbox
          id={ids.consent}
          checked={form.consent}
          onChange={(e) => update("consent", e.target.checked)}
          aria-invalid={errors.consent ? true : undefined}
          aria-describedby={errors.consent ? `${ids.consent}-error` : undefined}
          label="Nova Diagnostics may contact me about this request."
          description="Your details are used only to respond to you."
        />
        {errors.consent ? (
          <p id={`${ids.consent}-error`} className="mt-1.5 pl-[1.875rem] text-sm font-medium text-danger">
            {errors.consent}
          </p>
        ) : null}
      </div>
      {submitError ? <Alert tone="danger">{submitError}</Alert> : null}
      <Button type="submit" size="lg" block loading={submitting} icon={<Send />}>
        {submitting ? "Sending…" : "Send request"}
      </Button>
    </form>
  );
}
