"use client";

import { useCallback, useEffect, useRef, useState, type DragEvent, type FormEvent } from "react";

import { CheckCircle2, Copy, Eye, FileText, Layers, MessageCircle, UploadCloud, UserCheck, X } from "lucide-react";
import { Alert, Button, Card, Field, Input, describedBy, useFeedback } from "@/components/ds";
import { siteConfig } from "@/config/site";
import { applyLetterhead } from "@/lib/pdf/applyLetterhead";
import { displayName, isStaffNumber, last10, todayIST, whatsappLink } from "@/lib/staff";
import { reportDownloadUrl } from "@/lib/reportLinks";
import { staffSupabase as supabase } from "@/lib/supabase/staffClient";
import { onlineProfiles, personKey, type PatientRecord } from "@/lib/lab/people";
import type { Patient } from "@/lib/supabase/types";
import { cn, isValidIndianMobile, normalizeIndianMobile } from "@/lib/utils";
import { openPage } from "@/lib/lab/openPage";

const MAX_BYTES = 52_428_800; // 50 MB

function generateReportNumber() {
  const year = todayIST().slice(0, 4);
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let rand = "";
  const buf = new Uint8Array(6);
  crypto.getRandomValues(buf);
  for (const b of buf) rand += chars[b % chars.length];
  return `NOVA-${year}-${rand}`;
}

async function generateToken(): Promise<{ raw: string; hash: string }> {
  const buf = new Uint8Array(40);
  crypto.getRandomValues(buf);
  const raw = btoa(String.fromCharCode(...buf)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
  const hashBuf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw));
  const hash = Array.from(new Uint8Array(hashBuf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return { raw, hash };
}

/** Emails are matched case-insensitively at sign-in, so store them lowercase. */
function normalizeEmail(value: string) {
  const v = value.trim().toLowerCase();
  return v || null;
}

/** Strip characters that have meaning inside a PostgREST or() filter. */
function sanitizeSearch(value: string) {
  return value.replace(/[,()"\\%*:]/g, " ").trim();
}

type FormState = { patientName: string; patientMobile: string; patientEmail: string; testName: string; reportDate: string };
type FieldKey = keyof FormState | "file";

const emptyForm = (): FormState => ({ patientName: "", patientMobile: "", patientEmail: "", testName: "", reportDate: todayIST() });

const ids: Record<FieldKey, string> = {
  patientName: "up-name",
  patientMobile: "up-mobile",
  patientEmail: "up-email",
  testName: "up-test",
  reportDate: "up-date",
  file: "up-file",
};

type Result = { reportId: string; reportNumber: string; name: string; mobile: string; email: string | null; token: string; message: string };

export default function UploadReportPage() {
  const { toast, confirm } = useFeedback();
  const [form, setForm] = useState<FormState>(emptyForm);
  const [errors, setErrors] = useState<Partial<Record<FieldKey, string>>>({});
  const [file, setFile] = useState<File | null>(null);
  const [processedFile, setProcessedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [processingPdf, setProcessingPdf] = useState(false);
  const [letterheadApplied, setLetterheadApplied] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  // Each picked file gets a number; letterhead results for an older pick are ignored,
  // so a slow earlier PDF can never replace the one on screen.
  const pickId = useRef(0);

  // Patient lookup
  const [selectedPatient, setSelectedPatient] = useState<Patient | null>(null);
  type Suggestion = Patient | (PatientRecord & { online: true });
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const searchId = useRef(0);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!processedFile) return;
    const url = URL.createObjectURL(processedFile);
    void Promise.resolve().then(() => setPreviewUrl(url));
    return () => URL.revokeObjectURL(url);
  }, [processedFile]);

  const searchPatients = useCallback(async (query: string, id: number) => {
    const q = sanitizeSearch(query);
    if (q.length < 2) {
      setSuggestions([]);
      setShowSuggestions(false);
      return;
    }
    const [{ data }, profiles] = await Promise.all([
      supabase.from("patients").select("*")
        .or(`full_name.ilike.%${q}%,mobile.ilike.%${q}%,normalized_mobile.ilike.%${q}%,email.ilike.%${q}%`)
        .limit(6),
      onlineProfiles(q),
    ]);
    if (id !== searchId.current) return;
    const patients = (data ?? []) as Patient[];
    const online = profiles.filter(p => !patients.some(r =>
      personKey(r.full_name, r.mobile) === personKey(p.full_name, p.mobile) &&
      r.email?.trim().toLowerCase() === p.email?.trim().toLowerCase()
    )).map(p => ({ ...p, online: true as const }));
    setSuggestions([...patients, ...online].slice(0, 6));
    setShowSuggestions(true);
  }, []);

  const triggerSearch = (value: string) => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    const id = ++searchId.current;
    setSuggestions([]);
    debounceRef.current = setTimeout(() => void searchPatients(value, id), 280);
  };

  const update = (key: keyof FormState, value: string) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
    if (selectedPatient && (key === "patientName" || key === "patientMobile" || key === "patientEmail")) setSelectedPatient(null);
  };

  const selectPatient = (p: Suggestion) => {
    ++searchId.current;
    if (debounceRef.current) clearTimeout(debounceRef.current);
    // Only a register entry can supply a report's clinical patient ID.
    setSelectedPatient("online" in p ? null : p);
    setForm((f) => ({ ...f, patientName: displayName(p.full_name), patientMobile: p.mobile ?? "", patientEmail: p.email ?? "" }));
    setErrors((e) => ({ ...e, patientName: undefined, patientMobile: undefined }));
    setSuggestions([]);
    setShowSuggestions(false);
  };

  const takeFile = async (selected: File | null | undefined) => {
    if (!selected) return;
    if (selected.type !== "application/pdf") {
      setErrors((e) => ({ ...e, file: "Choose a PDF file." }));
      return;
    }
    if (selected.size > MAX_BYTES) {
      setErrors((e) => ({ ...e, file: "The PDF must be under 50 MB." }));
      return;
    }
    setErrors((e) => ({ ...e, file: undefined }));
    const id = ++pickId.current;
    setFile(selected);
    setProcessedFile(null);
    setPreviewUrl(null);
    setLetterheadApplied(false);
    setProcessingPdf(true);
    let out: File = selected;
    let applied = false;
    try {
      const result = await applyLetterhead(selected);
      out = result.file;
      applied = result.applied;
    } catch {
      out = selected;
    }
    if (id !== pickId.current) return;
    setProcessedFile(out);
    setLetterheadApplied(applied);
    setProcessingPdf(false);
  };

  const removeFile = () => {
    pickId.current += 1;
    setProcessingPdf(false);
    setFile(null);
    setProcessedFile(null);
    setPreviewUrl(null);
    setLetterheadApplied(false);
  };

  const validate = () => {
    const found: Partial<Record<FieldKey, string>> = {};
    if (!form.patientName.trim()) found.patientName = "Enter the patient's name as on the report.";
    if (!isValidIndianMobile(form.patientMobile)) found.patientMobile = "Enter a 10-digit Indian mobile number.";
    if (form.patientEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.patientEmail.trim())) found.patientEmail = "Check the email address, or leave it blank.";
    if (!form.testName.trim()) found.testName = "Enter the test name.";
    if (!form.reportDate) found.reportDate = "Choose the report date.";
    else if (form.reportDate > todayIST()) found.reportDate = "The report date can't be in the future.";
    if (!file) found.file = "Choose the report PDF.";
    setErrors(found);
    const first = (Object.keys(found) as FieldKey[])[0];
    if (first) document.getElementById(ids[first])?.focus();
    return !first;
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitError("");
    if (processingPdf) return;
    if (!validate()) return;
    if (!file || !processedFile) return;
    const uploadFile = processedFile;

    const mobile = normalizeIndianMobile(form.patientMobile);
    const name = displayName(form.patientName);
    const email = normalizeEmail(form.patientEmail);
    const staffNumber = isStaffNumber(mobile, name);

    // 1. Lab number used as the patient's mobile.
    if (staffNumber) {
      const ok = await confirm({
        title: "That's a Nova staff number",
        description:
          "WhatsApp messages for this report would go to the lab, not the patient, and it won't be linked to a patient record. Use the patient's own mobile if you can.",
        confirmLabel: "Upload anyway",
        cancelLabel: "Change the number",
      });
      if (!ok) {
        document.getElementById(ids.patientMobile)?.focus();
        return;
      }
    }

    setSubmitting(true);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) throw new Error("Your session has ended. Sign in again and retry.");

      // 2. Same mobile and test already uploaded today.
      const { data: sameDay } = await supabase
        .from("reports")
        .select("report_number, test_name")
        .eq("patient_mobile", mobile)
        .gte("created_at", new Date(`${todayIST()}T00:00:00+05:30`).toISOString());
      const dup = (sameDay ?? []).find((r) => r.test_name.trim().toLowerCase() === form.testName.trim().toLowerCase());
      if (dup) {
        setSubmitting(false);
        const ok = await confirm({
          title: "Possible duplicate",
          description: `${dup.report_number} for this mobile and test was already uploaded today. Upload another report anyway?`,
          confirmLabel: "Upload anyway",
        });
        if (!ok) return;
        setSubmitting(true);
      }

      // 3. Work out which patient record this belongs to.
      let patientId: string | null = selectedPatient?.id ?? null;
      let createPatient = false;
      if (!patientId && !staffNumber) {
        const { data: existingRows } = await supabase
          .from("patients")
          .select("id, full_name")
          .eq("mobile", mobile)
          .order("created_at", { ascending: true })
          .limit(1);
        const existing = existingRows?.[0] as { id: string; full_name: string } | undefined;
        if (existing) {
          const sameName = displayName(existing.full_name).toLowerCase() === name.toLowerCase();
          if (sameName) {
            patientId = existing.id;
          } else {
            setSubmitting(false);
            const same = await confirm({
              title: "Is this the same patient?",
              description: `This mobile is already saved for ${displayName(existing.full_name)}. Family members often share a phone.`,
              confirmLabel: `Yes, ${displayName(existing.full_name)}`,
              cancelLabel: "No, a different person",
            });
            setSubmitting(true);
            if (same) patientId = existing.id;
            else createPatient = true;
          }
        } else {
          createPatient = true;
        }
      }

      const reportNumber = generateReportNumber();
      const { raw: token, hash: tokenHash } = await generateToken();

      const filePath = `${reportNumber}/${uploadFile.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
      const { error: uploadError } = await supabase.storage.from("reports").upload(filePath, uploadFile, { contentType: "application/pdf", upsert: false });
      if (uploadError) {
        console.error("Report upload failed", uploadError.message);
        throw new Error("The PDF couldn't be uploaded. Check your connection and try again.");
      }

      if (createPatient) {
        const { data: newPatient, error: patientError } = await supabase
          .from("patients")
          .insert({ full_name: name, mobile, email, normalized_mobile: mobile, source: "report_upload" })
          .select("id")
          .single();
        if (patientError) console.error("Patient record not created", patientError.message);
        patientId = (newPatient as { id: string } | null)?.id ?? null;
      }

      const { data: inserted, error: insertError } = await supabase
        .from("reports")
        .insert({
          report_number: reportNumber,
          patient_id: patientId,
          patient_name: name,
          patient_mobile: mobile,
          patient_email: email,
          test_name: form.testName.trim(),
          report_date: form.reportDate,
          file_path: filePath,
          token_hash: tokenHash,
          token,
          status: "ready",
          uploaded_by: session.user.id,
        })
        .select("id")
        .single();

      if (insertError) {
        await supabase.storage.from("reports").remove([filePath]);
        console.error("Report insert failed", insertError.message);
        throw new Error("The report couldn't be saved, so nothing was published. Please try again.");
      }

      const url = reportDownloadUrl(token);
      const message = `Hello ${name}, your report from Nova Diagnostics is ready.\n\nReport No: ${reportNumber}\n\nDownload report:\n${url}\n\nNova Diagnostics\n${siteConfig.displayPhone}`;
      setResult({ reportId: (inserted as { id: string } | null)?.id ?? "", reportNumber, name, mobile, email, token, message });
      toast({ tone: "success", title: "Report published", description: reportNumber });
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const reset = () => {
    setResult(null);
    setForm(emptyForm());
    setErrors({});
    removeFile();
    setSelectedPatient(null);
  };

  const copyMessage = async () => {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.message);
      toast({ tone: "success", title: "Message copied", description: "Paste it into WhatsApp." });
    } catch {
      toast({ tone: "danger", title: "Couldn't copy" });
    }
  };

  /* ---------- Success ---------- */

  if (result) {
    const resultStaff = isStaffNumber(result.mobile, result.name);
    const wa = resultStaff ? null : whatsappLink(result.mobile, result.message);
    return (
      <div className="mx-auto flex max-w-2xl flex-col gap-6">
        <Card className="text-center">
          <span className="mx-auto grid size-14 place-items-center rounded-full bg-success-soft text-success">
            <CheckCircle2 className="size-7" aria-hidden="true" />
          </span>
          <h1 className="mt-4 text-xl font-semibold text-fg">Report published</h1>
          <p className="mt-1 text-sm text-fg-muted">
            {result.name} · <span className="font-mono">{result.reportNumber}</span>
          </p>
          <p className="mt-3 text-sm text-fg-subtle">Now send the secure link to the patient.</p>
        </Card>

        <Card padded={false} className="overflow-hidden">
          <pre className="whitespace-pre-wrap break-all p-5 font-sans text-sm leading-7 text-fg">{result.message}</pre>
          <div className="grid gap-2 border-t border-line bg-surface-muted/50 p-4 sm:grid-cols-2">
            {wa ? (
              <Button href={wa} icon={<MessageCircle />}>
                Open in WhatsApp
              </Button>
            ) : (
              <Button disabled icon={<MessageCircle />}>
                {resultStaff ? "Lab number, not sent" : "No valid mobile"}
              </Button>
            )}
            <Button variant="secondary" icon={<Copy />} onClick={() => void copyMessage()}>
              Copy message
            </Button>
          </div>
        </Card>

        <div className="flex flex-col gap-3 sm:flex-row">
          <Button variant="secondary" onClick={reset} className="sm:flex-1">
            Upload another report
          </Button>
          {result.reportId ? (
            <Button onClick={() => openPage(`/admin/reports/?id=${result.reportId}`)} className="sm:flex-1">
              {result.email ? "Open report to email it" : "Open report"}
            </Button>
          ) : null}
        </div>
      </div>
    );
  }

  /* ---------- Form ---------- */

  const mobileIsStaff = isStaffNumber(form.patientMobile, form.patientName);

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-fg">Upload a report</h1>
        <p className="mt-1 text-sm text-fg-subtle">Adds the Nova letterhead, stores the PDF privately and creates a secure link for the patient.</p>
      </div>

      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-6">
        <Card className="flex flex-col gap-5">
          <h2 className="text-sm font-semibold text-fg">
            <span className="mr-2 text-fg-subtle">1</span>Patient
          </h2>

          <div className="relative">
            {selectedPatient ? (
              <div className="flex items-center gap-3 rounded-md border border-teal-200 bg-teal-50 px-4 py-3">
                <UserCheck className="size-5 shrink-0 text-accent" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-fg">{displayName(selectedPatient.full_name)}</p>
                  <p className="text-sm text-fg-muted">
                    Existing patient · {selectedPatient.mobile}
                    {selectedPatient.email ? ` · ${selectedPatient.email}` : ""}
                  </p>
                </div>
                <Button variant="ghost" size="sm" icon={<X />} onClick={() => setSelectedPatient(null)}>
                  Change
                </Button>
              </div>
            ) : (
              <Field id={ids.patientName} label="Patient name" required hint="Start typing to find an existing patient." error={errors.patientName}>
                <Input
                  id={ids.patientName}
                  value={form.patientName}
                  onChange={(e) => {
                    update("patientName", e.target.value);
                    triggerSearch(e.target.value);
                  }}
                  onFocus={() => suggestions.length > 0 && setShowSuggestions(true)}
                  onBlur={() => setTimeout(() => setShowSuggestions(false), 150)}
                  placeholder="e.g. Rahul Sharma"
                  autoComplete="off"
                  role="combobox"
                  aria-expanded={showSuggestions && suggestions.length > 0}
                  aria-controls="up-suggestions"
                  aria-invalid={errors.patientName ? true : undefined}
                  aria-describedby={describedBy(ids.patientName, { hint: true, error: errors.patientName })}
                />
              </Field>
            )}
            {showSuggestions && suggestions.length > 0 && !selectedPatient ? (
              <ul id="up-suggestions" role="listbox" className="absolute inset-x-0 top-full z-10 mt-1 overflow-hidden rounded-md border border-line bg-surface shadow-lg">
                {suggestions.map((p) => (
                  <li key={p.id} role="option" aria-selected={false}>
                    <button
                      type="button"
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => selectPatient(p)}
                      className="flex w-full items-start gap-3 px-4 py-2.5 text-left hover:bg-surface-muted"
                    >
                      <UserCheck className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden="true" />
                      <span className="min-w-0">
                        <span className="block text-sm font-medium text-fg">{displayName(p.full_name)}</span>
                        <span className="block text-xs text-fg-subtle">
                          {"online" in p && "Online profile · "}{p.mobile || "No mobile"}
                          {p.email ? ` · ${p.email}` : ""}
                          {p.mobile && isStaffNumber(p.mobile, p.full_name) ? " · lab number" : ""}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>

          {!selectedPatient ? (
            <div className="grid gap-5 sm:grid-cols-2">
              <Field id={ids.patientMobile} label="Patient's mobile" required error={errors.patientMobile}>
                <Input
                  id={ids.patientMobile}
                  value={form.patientMobile}
                  onChange={(e) => {
                    update("patientMobile", e.target.value);
                    if (last10(e.target.value).length >= 4) triggerSearch(e.target.value);
                  }}
                  onBlur={() => setTimeout(() => setShowSuggestions(false), 150)}
                  inputMode="tel"
                  placeholder="98765 43210"
                  aria-invalid={errors.patientMobile ? true : undefined}
                  aria-describedby={describedBy(ids.patientMobile, { error: errors.patientMobile })}
                />
              </Field>
              <Field id={ids.patientEmail} label="Email" optional hint="Lets the patient sign in to see all their reports." error={errors.patientEmail}>
                <Input
                  id={ids.patientEmail}
                  type="email"
                  value={form.patientEmail}
                  onChange={(e) => update("patientEmail", e.target.value)}
                  placeholder="patient@example.com"
                  aria-invalid={errors.patientEmail ? true : undefined}
                  aria-describedby={describedBy(ids.patientEmail, { hint: true, error: errors.patientEmail })}
                />
              </Field>
            </div>
          ) : null}

          {mobileIsStaff ? (
            <Alert tone="warning" title="This is a Nova staff number">
              Please use the patient&apos;s own mobile. Reports sent to this number go to the lab, and different patients get mixed together.
            </Alert>
          ) : null}
        </Card>

        <Card className="flex flex-col gap-5">
          <h2 className="text-sm font-semibold text-fg">
            <span className="mr-2 text-fg-subtle">2</span>Test
          </h2>
          <div className="grid gap-5 sm:grid-cols-[1fr_12rem]">
            <Field id={ids.testName} label="Test name" required error={errors.testName}>
              <Input
                id={ids.testName}
                value={form.testName}
                onChange={(e) => update("testName", e.target.value)}
                placeholder="e.g. CBC, ESR"
                aria-invalid={errors.testName ? true : undefined}
                aria-describedby={describedBy(ids.testName, { error: errors.testName })}
              />
            </Field>
            <Field id={ids.reportDate} label="Report date" required error={errors.reportDate}>
              <Input
                id={ids.reportDate}
                type="date"
                max={todayIST()}
                value={form.reportDate}
                onChange={(e) => update("reportDate", e.target.value)}
                aria-invalid={errors.reportDate ? true : undefined}
                aria-describedby={describedBy(ids.reportDate, { error: errors.reportDate })}
              />
            </Field>
          </div>
        </Card>

        <Card className="flex flex-col gap-4">
          <h2 className="text-sm font-semibold text-fg">
            <span className="mr-2 text-fg-subtle">3</span>Report PDF
          </h2>
          {file ? (
            <div className="flex flex-col gap-3">
              <div className="flex items-center gap-4 rounded-md border border-line-strong p-4">
                <span className="grid size-10 shrink-0 place-items-center rounded-md bg-teal-50 text-accent">
                  <FileText className="size-5" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-fg">{file.name}</p>
                  <p className="text-xs text-fg-subtle">
                    {processingPdf ? "Adding the Nova letterhead…" : letterheadApplied ? "Letterhead added" : "Original PDF (no letterhead)"}
                  </p>
                </div>
                {previewUrl && !processingPdf ? (
                  <Button href={previewUrl} variant="secondary" size="sm" icon={<Eye />} external target="_blank" rel="noopener noreferrer">
                    Preview
                  </Button>
                ) : null}
                <Button variant="ghost" size="sm" icon={<X />} onClick={removeFile}>
                  Remove
                </Button>
              </div>
              {!processingPdf && letterheadApplied ? (
                <p className="flex items-center gap-2 text-sm text-success">
                  <Layers className="size-4" aria-hidden="true" /> Check the preview, then publish.
                </p>
              ) : null}
              {!processingPdf && processedFile && !letterheadApplied ? (
                <Alert tone="warning">The Nova letterhead couldn&apos;t be added to this PDF. If you publish now, the patient gets the original without it.</Alert>
              ) : null}
            </div>
          ) : (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e: DragEvent<HTMLDivElement>) => {
                e.preventDefault();
                setDragging(false);
                void takeFile(e.dataTransfer.files?.[0]);
              }}
              className={cn(
                "flex flex-col items-center rounded-md border border-dashed px-6 py-10 text-center transition-colors",
                dragging ? "border-focus bg-teal-50" : "border-line-strong bg-canvas",
                errors.file && "border-danger",
              )}
            >
              <UploadCloud className="size-8 text-fg-subtle" aria-hidden="true" />
              <p className="mt-3 text-sm text-fg-muted">
                Drag the PDF here, or{" "}
                <button id={ids.file} type="button" onClick={() => fileInput.current?.click()} className="font-semibold text-accent underline-offset-4 hover:underline">
                  choose a file
                </button>
              </p>
              <p className="mt-1 text-xs text-fg-subtle">PDF only, up to 50 MB</p>
              {errors.file ? <p className="mt-2 text-sm font-medium text-danger">{errors.file}</p> : null}
            </div>
          )}
          <input
            ref={fileInput}
            type="file"
            accept="application/pdf"
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(e) => {
              void takeFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </Card>

        {submitError ? <Alert tone="danger">{submitError}</Alert> : null}

        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button variant="ghost" href="/admin/reports">
            Cancel
          </Button>
          <Button type="submit" size="lg" loading={submitting} disabled={processingPdf}>
            {processingPdf ? "Preparing PDF…" : submitting ? "Publishing…" : "Publish report"}
          </Button>
        </div>
      </form>
    </div>
  );
}
