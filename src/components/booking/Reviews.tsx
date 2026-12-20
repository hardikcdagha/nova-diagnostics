"use client";
import { useEffect, useState } from "react";
import { Button, Card } from "@/components/ds";
import { estimate, slugFor, type QuoteLine } from "@/lib/booking";
import { patientSupabase as db } from "@/lib/supabase/patientClient";
import { useVisit } from "@/components/VisitSelection";
import { useRouter } from "next/navigation";
import { Quote } from "./Quote";
import { overlaps } from "@/lib/overlaps";

type Review = {
  id: string;
  prescription_id: string | null;
  created_at: string;
  instructions: string | null;
  proposal: QuoteLine[] | null;
  accepted_at: string | null;
};
export function PatientReviews({ owner }: { owner: string }) {
  const [rows, load] = useState<Review[]>([]);
  const [error, say] = useState("");
  const [busy, wait] = useState(false);
  const { save, ready } = useVisit();
  const router = useRouter();
  useEffect(() => {
    let live = true;
    void db
      .from("booking_reviews")
      .select("id,prescription_id,created_at,instructions,proposal,accepted_at")
      .eq("owner_id", owner)
      .order("created_at", { ascending: false })
      .then(({ data, error }) => {
        if (!live) return;
        if (error) say("Couldn’t load lab reviews. Refresh to retry.");
        else load(data);
      });
    return () => {
      live = false;
    };
  }, [owner]);
  async function accept(row: Review) {
    if (!row.proposal || busy) return;
    wait(true);
    const { error } = await db.rpc("nova_review", { ref: row.id, approved: row.proposal });
    if (error) {
      say("Please refresh and review the current quote before continuing.");
      wait(false);
      return;
    }
    const items = row.proposal;
    if (
      await save((old) => ({
        selected: [...new Set([...old.selected, ...items.map((t) => slugFor(t.code))])],
        prices: { ...old.prices, ...Object.fromEntries(items.map((t) => [slugFor(t.code), t.price_inr])) },
      }))
    )
      router.push("/book/");
    wait(false);
  }
  return (
    <>
      {error && <p role="alert">{error}</p>}
      {rows.map((row) => (
        <Card key={row.id}>
          <h2>
            {row.prescription_id ? "Prescription" : "Quote request"} ·{" "}
            {new Date(row.created_at).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}
          </h2>
          <p className="text-sm wrap-anywhere mb-3">Reference · {row.id}</p>
          {!row.proposal ? (
            <p>Awaiting lab review</p>
          ) : (
            <div className="grid gap-3">
              <strong>{row.accepted_at ? "Quote accepted" : "Ready for your review"}</strong>
              <p>{row.instructions}</p>
              <Quote visit="lab" quote={estimate(row.proposal, "lab")} lines />
              <p>At home, the test subtotal applies. Collection is free in covered areas.</p>
              {overlaps(row.proposal).map((text) => (
                <p key={text}>{text}. Review the overlap in your cart.</p>
              ))}
              <Button disabled={!ready || busy} onClick={() => void accept(row)}>
                {row.accepted_at ? "Add tests to cart" : "Accept and add to cart"}
              </Button>
            </div>
          )}
        </Card>
      ))}
    </>
  );
}
