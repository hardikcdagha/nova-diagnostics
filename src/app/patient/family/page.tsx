"use client";

/**
 * /patient/family — people this patient books tests for. Rows belong to the
 * signed-in account only (row security on family_members).
 */

import { useCallback, useEffect, useState } from "react";
import { Pencil, Plus, Trash2, Users } from "lucide-react";
import { Alert, Button, Card, Drawer, EmptyState, Field, Input, Select, Skeleton, useFeedback } from "@/components/ds";
import { AccountFrame } from "@/components/patient/AccountFrame";
import { usePatientSession } from "@/components/patient/usePatientSession";
import { patientSupabase as db } from "@/lib/supabase/patientClient";
import { isValidIndianMobile, normalizeIndianMobile } from "@/lib/utils";

type Member = { id: string; full_name: string; relation: string; date_of_birth: string | null; sex: string | null; mobile: string | null };

const RELATIONS = [
  { value: "spouse", label: "Spouse" },
  { value: "child", label: "Child" },
  { value: "parent", label: "Parent" },
  { value: "sibling", label: "Brother or sister" },
  { value: "grandparent", label: "Grandparent" },
  { value: "self", label: "Myself" },
  { value: "other", label: "Other" },
];
const relationLabel = (r: string) => RELATIONS.find((x) => x.value === r)?.label ?? r;

function ageFrom(dob: string | null) {
  if (!dob) return null;
  const d = new Date(`${dob}T00:00:00`);
  const now = new Date();
  let y = now.getFullYear() - d.getFullYear();
  if (now < new Date(now.getFullYear(), d.getMonth(), d.getDate())) y -= 1;
  return y;
}

export default function FamilyPage() {
  const { user } = usePatientSession();
  const { toast, confirm } = useFeedback();
  const [members, setMembers] = useState<Member[] | null>(null);
  const [error, setError] = useState("");
  const [edit, setEdit] = useState<Member | "new" | null>(null);

  const load = useCallback(async () => {
    const { data, error: err } = await db.from("family_members").select("id, full_name, relation, date_of_birth, sex, mobile").order("created_at");
    if (err) {
      setError(/schema cache|does not exist/i.test(err.message) ? "Family members aren't available yet." : "We couldn't load your family list. Please try again.");
      setMembers([]);
      return;
    }
    setMembers((data ?? []) as Member[]);
  }, []);

  useEffect(() => {
    if (!user) return;
    void Promise.resolve().then(load);
  }, [user, load]);

  const remove = async (m: Member) => {
    const ok = await confirm({
      title: `Remove ${m.full_name}?`,
      description: "Their past bookings and reports stay. You can add them again any time.",
      confirmLabel: "Remove",
      tone: "danger",
    });
    if (!ok) return;
    const { error: err } = await db.from("family_members").delete().eq("id", m.id);
    if (err) toast({ tone: "danger", title: "Couldn't remove", description: "Please try again." });
    else {
      toast({ tone: "success", title: "Removed" });
      await load();
    }
  };

  return (
    <AccountFrame
      user={user}
      title="Family"
      description="People you book tests for. Pick them in one tap when booking."
      actions={
        <Button size="sm" icon={<Plus />} onClick={() => setEdit("new")} disabled={!user}>
          Add person
        </Button>
      }
    >
      {error ? <Alert tone="warning">{error}</Alert> : null}
      {!members ? (
        <Skeleton className="h-48 w-full" />
      ) : members.length === 0 ? (
        <Card padded={false}>
          <EmptyState
            icon={<Users />}
            title="No family members yet"
            description="Add your parents, spouse or children to book for them faster."
            action={
              <Button icon={<Plus />} onClick={() => setEdit("new")}>
                Add a family member
              </Button>
            }
          />
        </Card>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {members.map((m) => {
            const age = ageFrom(m.date_of_birth);
            return (
              <li key={m.id}>
                <Card className="flex h-full items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-fg">{m.full_name}</p>
                    <p className="text-sm text-fg-muted">
                      {[relationLabel(m.relation), age != null ? `${age} y` : null, m.sex ? m.sex[0].toUpperCase() + m.sex.slice(1) : null].filter(Boolean).join(" · ")}
                    </p>
                    {m.mobile ? <p className="text-sm text-fg-subtle">{m.mobile}</p> : null}
                  </div>
                  <div className="flex shrink-0 gap-1">
                    <Button size="sm" variant="ghost" icon={<Pencil />} aria-label={`Edit ${m.full_name}`} onClick={() => setEdit(m)} />
                    <Button size="sm" variant="ghost" icon={<Trash2 />} aria-label={`Remove ${m.full_name}`} onClick={() => void remove(m)} />
                  </div>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
      <Button href="/book/" variant="secondary" className="self-start">
        Book a test for someone
      </Button>

      {edit && user ? <MemberDrawer userId={user.id} member={edit === "new" ? null : edit} onClose={() => setEdit(null)} onSaved={load} /> : null}
    </AccountFrame>
  );
}

function MemberDrawer({ userId, member, onClose, onSaved }: { userId: string; member: Member | null; onClose: () => void; onSaved: () => Promise<void> }) {
  const { toast } = useFeedback();
  const [f, setF] = useState({
    full_name: member?.full_name ?? "",
    relation: member?.relation ?? "parent",
    date_of_birth: member?.date_of_birth ?? "",
    sex: member?.sex ?? "",
    mobile: member?.mobile ?? "",
  });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f, v: string) => {
    setF((x) => ({ ...x, [k]: v }));
    setErr("");
  };
  const today = new Date().toISOString().slice(0, 10);

  const save = async () => {
    if (f.full_name.trim().length < 2) return setErr("Enter their full name.");
    if (f.mobile && !isValidIndianMobile(f.mobile)) return setErr("Check the mobile number, or leave it blank.");
    if (f.date_of_birth && f.date_of_birth > today) return setErr("The date of birth can't be in the future.");
    setBusy(true);
    const row = {
      full_name: f.full_name.trim(),
      relation: f.relation,
      date_of_birth: f.date_of_birth || null,
      sex: f.sex || null,
      mobile: f.mobile ? normalizeIndianMobile(f.mobile) : null,
    };
    const res = member ? await db.from("family_members").update(row).eq("id", member.id) : await db.from("family_members").insert({ ...row, account_user_id: userId });
    setBusy(false);
    if (res.error) {
      setErr("We couldn't save this. Please try again.");
      return;
    }
    await onSaved();
    toast({ tone: "success", title: member ? "Saved" : "Added", description: row.full_name });
    onClose();
  };

  return (
    <Drawer
      open
      onClose={onClose}
      title={member ? `Edit ${member.full_name}` : "Add a family member"}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={busy} onClick={() => void save()}>
            Save
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        {err ? <Alert tone="danger">{err}</Alert> : null}
        <Field id="fm-name" label="Full name">
          <Input id="fm-name" value={f.full_name} onChange={(e) => set("full_name", e.target.value)} autoComplete="off" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field id="fm-rel" label="Relation">
            <Select id="fm-rel" value={f.relation} onChange={(e) => set("relation", e.target.value)}>
              {RELATIONS.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="fm-sex" label="Sex" hint="Normal ranges depend on it.">
            <Select id="fm-sex" value={f.sex} onChange={(e) => set("sex", e.target.value)} aria-describedby="fm-sex-hint">
              <option value="">Choose</option>
              <option value="female">Female</option>
              <option value="male">Male</option>
              <option value="other">Other</option>
            </Select>
          </Field>
        </div>
        <Field id="fm-dob" label="Date of birth" optional hint="Used to fill in the age when booking.">
          <Input id="fm-dob" type="date" max={today} value={f.date_of_birth} onChange={(e) => set("date_of_birth", e.target.value)} aria-describedby="fm-dob-hint" />
        </Field>
        <Field id="fm-mobile" label="Their mobile" optional>
          <Input id="fm-mobile" inputMode="tel" value={f.mobile} onChange={(e) => set("mobile", e.target.value)} />
        </Field>
      </div>
    </Drawer>
  );
}
