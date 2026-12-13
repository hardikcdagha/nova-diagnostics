"use client";

/** Record a payment made to a referring doctor (part payments are fine). */
import { useState } from "react";
import { HandCoins } from "lucide-react";
import { Button, Card, Field, Input, Select, useFeedback } from "@/components/ds";
import { explain } from "@/lib/lab/api";
import { MODES } from "@/lib/lab/doctorMoney";
import { rupees } from "@/lib/lab/logic";
import { staffSupabase as db } from "@/lib/supabase/staffClient";
import { todayIST } from "@/lib/staff";

export function DoctorPaymentForm({ doctor, due, onCancel, onSaved }: { doctor: { id: string; name: string }; due: number; onCancel: () => void; onSaved: () => Promise<void> }) {
  const { toast } = useFeedback();
  const [amount, setAmount] = useState(due > 0 ? String(Math.round(due)) : "");
  const [paidOn, setPaidOn] = useState(todayIST());
  const [mode, setMode] = useState("cash");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const a = Number(amount);
    if (!a || a <= 0) return toast({ tone: "warning", title: "Enter the amount paid" });
    setBusy(true);
    const res = await db.from("lab_doctor_payouts").insert({ doctor_id: doctor.id, amount_inr: a, paid_on: paidOn, mode, reference: reference.trim() || null, note: note.trim() || null });
    setBusy(false);
    if (res.error) return toast({ tone: "danger", title: "Couldn't record the payment", description: explain(res.error, "Please try again.") });
    toast({ tone: "success", title: `${rupees(a)} paid to ${doctor.name}` });
    await onSaved();
  };
  return (
    <Card className="border-teal-200">
      <h3 className="font-semibold text-fg">Pay {doctor.name}</h3>
      <p className="mt-0.5 text-xs text-fg-subtle">Part payments are fine. Whatever is left stays owed.</p>
      <div className="mt-4 flex flex-col gap-3">
        <Field id="po-amount" label="Amount (₹)">
          <Input id="po-amount" inputMode="decimal" autoFocus value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} />
        </Field>
        {due > 0 && Number(amount) !== Math.round(due) ? (
          <button type="button" className="-mt-1 self-start text-xs text-accent hover:underline" onClick={() => setAmount(String(Math.round(due)))}>
            Pay everything owed, {rupees(Math.round(due))}
          </button>
        ) : null}
        <div className="grid grid-cols-2 gap-3">
          <Field id="po-date" label="Paid on">
            <Input id="po-date" type="date" max={todayIST()} value={paidOn} onChange={(e) => setPaidOn(e.target.value || todayIST())} />
          </Field>
          <Field id="po-mode" label="Mode">
            <Select id="po-mode" value={mode} onChange={(e) => setMode(e.target.value)}>
              {MODES.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        {mode !== "cash" ? (
          <Field id="po-ref" label="Reference" optional>
            <Input id="po-ref" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="UPI ref, cheque no…" />
          </Field>
        ) : null}
        <Field id="po-note" label="Note" optional>
          <Input id="po-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. advance for November" />
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
          <Button loading={busy} icon={<HandCoins />} onClick={() => void save()}>
            Record payment
          </Button>
        </div>
      </div>
    </Card>
  );
}
