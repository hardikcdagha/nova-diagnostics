"use client";
import { useState } from "react";
import { AccountFrame } from "@/components/patient/AccountFrame";
import { usePatientSession } from "@/components/patient/usePatientSession";
import { blankAddress } from "@/components/patient/profile";
import { patientSupabase as db } from "@/lib/supabase/patientClient";
import { Alert, Button, Card, Field, Input, useFeedback } from "@/components/ds";

export default function Addresses() {
  const { user, refresh } = usePatientSession();
  const [address, setAddress] = useState(blankAddress);
  const [editing, setEditing] = useState("");
  const [busy, setBusy] = useState(false);
  const { confirm, toast } = useFeedback();
  async function save(remove = false) {
    if (!user || busy) return;
    if (
      remove &&
      !(await confirm({
        title: "Remove this address?",
        description: "Past bookings stay unchanged.",
        confirmLabel: "Remove",
      }))
    )
      return;
    setBusy(true);
    const q = db.from("patient_addresses");
    const { error } = await (
      remove
        ? q.delete().eq("id", editing).eq("owner_id", user.id)
        : q.upsert({ ...address, owner_id: user.id, ...(editing === "new" ? {} : { id: editing }) })
    )
      .select("id")
      .single();
    if (error) toast({ tone: "danger", title: "Couldn’t save your changes. Try again." });
    else {
      await refresh();
      setEditing("");
      toast({ tone: "success", title: remove ? "Address removed" : "Address saved" });
    }
    setBusy(false);
  }
  const labels = {
    label: "Address label",
    house: "Flat or house",
    building: "Building or society",
    locality: "Street or sector",
    pincode: "Pincode",
    landmark: "Landmark",
  };
  return (
    <AccountFrame
      user={user}
      title="Saved addresses"
      description="Choose a saved address at checkout. Coverage is checked each time."
    >
      {user?.failed && (
        <Alert tone="warning">
          Couldn’t load your addresses. <button onClick={() => void refresh()}>Retry</button>
        </Alert>
      )}
      {!editing && user && (
        <>
          {user.addresses.map((a) => (
            <Card key={a.id}>
              <strong>{a.label}</strong>
              <p className="my-2">
                {[a.house, a.building, a.locality, a.landmark, a.pincode].filter(Boolean).join(", ")}
              </p>
              <Button
                variant="secondary"
                onClick={() => {
                  setAddress(a);
                  setEditing(a.id);
                }}
              >
                Edit address
              </Button>
            </Card>
          ))}
          <Button
            className="self-start"
            onClick={() => {
              setAddress(blankAddress);
              setEditing("new");
            }}
          >
            Add address
          </Button>
        </>
      )}
      {editing && (
        <Card>
          <form
            className="grid gap-4 sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            {(Object.keys(labels) as (keyof typeof labels)[]).map((k) => (
              <Field key={k} id={k} label={labels[k]} optional={k === "landmark"}>
                <Input
                  id={k}
                  value={address[k] || ""}
                  required={k !== "landmark"}
                  maxLength={k === "label" ? 48 : 120}
                  pattern={k === "pincode" ? "[1-9][0-9]{5}" : undefined}
                  onChange={(e) => setAddress({ ...address, [k]: e.target.value })}
                />
              </Field>
            ))}
            <div className="flex flex-wrap gap-2 sm:col-span-2">
              <Button type="submit" loading={busy}>
                Save address
              </Button>
              <Button type="button" variant="ghost" onClick={() => setEditing("")}>
                Cancel
              </Button>
              {editing !== "new" && (
                <Button type="button" variant="ghost" onClick={() => void save(true)}>
                  Remove
                </Button>
              )}
            </div>
          </form>
        </Card>
      )}
    </AccountFrame>
  );
}
