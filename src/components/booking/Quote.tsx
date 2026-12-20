import { inr, type BookingQuote, type VisitMode } from "@/lib/booking";

export function Quote({ quote, visit, lines = false }: { quote: BookingQuote; visit: VisitMode; lines?: boolean }) {
  return (
    <dl className="grid gap-2 text-sm tabular-nums" aria-label="Price breakdown">
      {lines && quote.tests.map(line => (
        <div key={line.code} className="flex items-baseline justify-between gap-3">
          <dt className="text-fg-muted">{line.name}</dt><dd>{inr(line.price_inr)}</dd>
        </div>
      ))}
      {quote.tests.length > 0 && (
        <div className="flex justify-between gap-3">
          <dt className="text-fg-muted">{quote.total === null ? "Priced tests only" : "Test subtotal"}</dt>
          <dd>{inr(quote.subtotal)}</dd>
        </div>
      )}
      {visit === "home" && (
        <div className="flex justify-between gap-3"><dt>Home collection</dt><dd className="font-medium">Free</dd></div>
      )}
      {quote.discount > 0 && (
        <div className="flex justify-between gap-3 text-accent"><dt>Online lab discount</dt><dd>−{inr(quote.discount)}</dd></div>
      )}
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-t border-line pt-3 font-semibold">
        <dt>{quote.total === null ? "Total" : visit === "lab" ? "Pay at the lab" : "Pay at collection"}</dt>
        <dd className={quote.total === null ? "text-fg-muted" : "text-xl"}>{quote.total === null ? "To be confirmed" : inr(quote.total)}</dd>
      </div>
    </dl>
  );
}
