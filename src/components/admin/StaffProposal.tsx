"use client";
import { useState, useEffect } from "react";
import { Button, Field, Input } from "@/components/ds";
import { staffSupabase as db } from "@/lib/supabase/staffClient";
import { inr, type QuoteLine } from "@/lib/booking";
export function StaffProposal({ id }: { id: string }) {
  const [review, show] = useState<{ accepted_at: string | null; proposal: QuoteLine[] | null } | null>(null);
  const [tests, load] = useState<QuoteLine[]>([]);
  const [codes, pick] = useState<string[]>([]);
  const [note, write] = useState("");
  const [busy, wait] = useState(false);
  const [message, say] = useState("");
  useEffect(() => {
    let live = true;
    void (async () => {
      const { data: r, error } = await db
        .from("booking_reviews")
        .select("accepted_at,proposal,instructions")
        .eq("id", id)
        .maybeSingle();
      if (!live) return;
      if (error) {
        say("Couldn’t load review status.");
        return;
      }
      if (!r) return;
      const { data } = await db.from("booking_catalogue").select("code,name,price_inr").order("name");
      if (!live) return;
      show(r);
      load(data || []);
      pick((r.proposal || []).map((x: QuoteLine) => x.code));
      write(r.instructions || "");
    })();
    return () => {
      live = false;
    };
  }, [id]);
  async function publish() {
    wait(true);
    const { error } = await db.rpc("nova_review", { ref: id, codes, message: note });
    wait(false);
    say(
      error
        ? "Couldn’t publish. Refresh and check the quote."
        : "Published in My bookings. The patient can now accept this quote.",
    );
  }
  return (
    <section className="grid gap-3 text-sm">
      <p className="wrap-anywhere">Reference · {id}</p>
      {review?.accepted_at ? (
        <p>Patient accepted this quote.</p>
      ) : (
        review && (
          <details>
            <summary className="cursor-pointer">
              {review.proposal ? "Edit proposed tests" : "Propose tests for patient review"}
            </summary>
            <div className="my-3 grid max-h-48 gap-2 overflow-auto">
              {tests.map((t) => (
                <label key={t.code}>
                  <input
                    type="checkbox"
                    checked={codes.includes(t.code)}
                    onChange={(e) =>
                      pick(e.target.checked ? [...codes, t.code] : codes.filter((x) => x !== t.code))
                    }
                  />{" "}
                  {t.name} · {inr(t.price_inr)}
                </label>
              ))}
            </div>
            <Field label="Approved preparation instructions" id="prep" required>
              <Input id="prep" value={note} maxLength={1000} onChange={(e) => write(e.target.value)} />
            </Field>
            <Button
              className="mt-3"
              type="button"
              disabled={busy || !codes.length || !note.trim()}
              onClick={publish}
            >
              Publish quote to account
            </Button>
          </details>
        )
      )}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
