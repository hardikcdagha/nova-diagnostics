"use client";

/** Add or edit a referring doctor (Referring doctors page). */
import { useState } from "react";
import { Trash2 } from "lucide-react";
import { Button, Checkbox, Drawer, Field, Input, useFeedback } from "@/components/ds";
import { useStaff } from "@/components/admin/AdminLayoutShell";
import { saveDoctor } from "@/lib/lab/api";
import { doctorName } from "@/lib/lab/people";
import type { LabDoctor } from "@/lib/lab/types";
import { staffSupabase } from "@/lib/supabase/staffClient";

export function DoctorDrawer({ value, onClose, onSaved }: { value: LabDoctor | "new"; onClose: () => void; onSaved: () => Promise<void> }) {
  const { toast, confirm } = useFeedback();
  const { isAdmin } = useStaff();
  const init = value === "new" ? null : value;
  const [f, setF] = useState({
    name: init?.name ?? "",
    qualification: init?.qualification ?? "",
    clinic: init?.clinic ?? "",
    mobile: init?.mobile ?? "",
    email: init?.email ?? "",
    referral_pct: init?.referral_pct?.toString() ?? "",
    is_active: init?.is_active ?? true,
  });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f, v: string | boolean) => setF((x) => ({ ...x, [k]: v }));
  const save = async () => {
    if (!f.name.trim()) return toast({ tone: "warning", title: "Enter the doctor's name" });
    setBusy(true);
    try {
      await saveDoctor({
        ...(init ? { id: init.id } : {}),
        name: doctorName(f.name),
        qualification: f.qualification.trim() || null,
        clinic: f.clinic.trim() || null,
        mobile: f.mobile.trim() || null,
        email: f.email.trim() || null,
        referral_pct: f.referral_pct ? Number(f.referral_pct) : null,
        is_active: f.is_active,
      });
      await onSaved();
      toast({ tone: "success", title: "Doctor saved" });
      onClose();
    } catch (e) {
      toast({ tone: "danger", title: "Couldn't save", description: e instanceof Error ? e.message : undefined });
    } finally {
      setBusy(false);
    }
  };
  // Orders keep the doctor's name as printed, so removing a doctor never changes past reports or statements.
  const remove = async () => {
    if (!init) return;
    const ok = await confirm({
      title: `Remove ${init.name}?`,
      description: "They leave the Referred by list. Past orders and doctor statements keep their name. This can't be undone; to hide them for now, untick Active instead.",
      confirmLabel: "Remove doctor",
      tone: "danger",
    });
    if (!ok) return;
    setBusy(true);
    const { error } = await staffSupabase.from("lab_doctors").delete().eq("id", init.id);
    setBusy(false);
    if (error) return toast({ tone: "danger", title: "Couldn't remove", description: error.message });
    await onSaved();
    toast({ tone: "success", title: `${init.name} removed` });
    onClose();
  };
  return (
    <Drawer open onClose={onClose} title={init ? init.name : "New referring doctor"} footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={busy} onClick={() => void save()}>
            Save
          </Button>
        </div>
      }>
      <div className="flex flex-col gap-4">
        <Field id="dr-name" label="Name">
          <Input id="dr-name" value={f.name} onChange={(e) => set("name", e.target.value)} placeholder="Dr. …" />
        </Field>
        <Field id="dr-qual" label="Qualification" optional>
          <Input id="dr-qual" value={f.qualification} onChange={(e) => set("qualification", e.target.value)} placeholder="MBBS, MD" />
        </Field>
        <Field id="dr-clinic" label="Clinic or hospital" optional>
          <Input id="dr-clinic" value={f.clinic} onChange={(e) => set("clinic", e.target.value)} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field id="dr-mobile" label="Mobile" optional>
            <Input id="dr-mobile" inputMode="tel" value={f.mobile} onChange={(e) => set("mobile", e.target.value)} />
          </Field>
          <Field id="dr-pct" label="Referral fee %" optional hint="Used for tests that have no % of their own. Cuts are worked out on every order.">
            <Input id="dr-pct" inputMode="decimal" value={f.referral_pct} onChange={(e) => set("referral_pct", e.target.value.replace(/[^\d.]/g, ""))} />
          </Field>
        </div>
        <Field id="dr-email" label="Email" optional>
          <Input id="dr-email" type="email" value={f.email} onChange={(e) => set("email", e.target.value)} />
        </Field>
        <Checkbox id="dr-active" checked={f.is_active} onChange={(e) => set("is_active", e.target.checked)} label="Active (shown in Referred by)" />
        {init && isAdmin ? (
          <Button variant="secondary" size="sm" icon={<Trash2 />} disabled={busy} onClick={() => void remove()} className="self-start border-danger/40 text-danger hover:bg-danger-soft hover:text-danger">
            Remove doctor
          </Button>
        ) : null}
      </div>
    </Drawer>
  );
}
