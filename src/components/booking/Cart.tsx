"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowRight, Check, ShoppingCart, X } from "lucide-react";
import type { HealthPackage } from "@/data/packages";
import { usePackageOffer } from "../PackagePrice";
import { useVisit } from "@/components/VisitSelection";
import { useBookingCatalogue } from "./Catalogue";
import { estimate, inr } from "@/lib/booking";
import { overlaps } from "@/lib/overlaps";

export function RequestQuote({ name, label = "Request quote" }: { name: string; label?: string }) {
  const { setInquiry } = useVisit();
  return (
    <Link href="/contact/#book" className="nova-add" onClick={() => setInquiry(name)}>
      {label}
    </Link>
  );
}

export function CartAction({
  slug,
  name,
  price,
  loading = false,
}: {
  slug: string;
  name: string;
  price?: number;
  loading?: boolean;
}) {
  const cart = useVisit();
  const [saving, setSaving] = useState(false);
  const inFlight = useRef(false);
  const added = cart.selected.includes(slug);
  if (price === undefined && !loading) return <RequestQuote name={name} />;
  return (
    <button
      className="nova-add"
      type="button"
      disabled={!cart.ready || saving || loading}
      aria-label={(added ? "View cart · " : "Add to cart · ") + name}
      data-added={added}
      aria-busy={saving}
      onClick={async (event) => {
        if (inFlight.current || event.detail > 1) return;
        if (added) {
          cart.setOpen(true);
          return;
        }
        if (saving || !price) return;
        inFlight.current = true;
        setSaving(true);
        await cart.add(slug, price, name, event.currentTarget);
        inFlight.current = false;
        setSaving(false);
      }}
    >
      {added ? (
        <>
          <Check size={16} aria-hidden /> In cart
        </>
      ) : saving ? (
        "Adding…"
      ) : loading ? (
        "Checking…"
      ) : (
        "Add to cart"
      )}
    </button>
  );
}

export function PackageCart({ healthPackage: p }: { healthPackage: HealthPackage }) {
  const offerActive = usePackageOffer();
  return <CartAction slug={p.slug} name={p.name} loading={offerActive === null}
    price={offerActive ? p.christmasPrice : p.packagePrice} />;
}

export function DetailCart({ slug }: { slug: string }) {
  const { bySlug, error, ready, refresh } = useBookingCatalogue();
  const item = bySlug.get(slug);
  return error ? (
    <button className="nova-add" onClick={refresh}>
      Retry prices
    </button>
  ) : (
    <CartAction slug={slug} name={item?.name || slug} loading={!ready} price={item?.rate?.price_inr} />
  );
}

export function CartLines({ catalogue }: { catalogue: ReturnType<typeof useBookingCatalogue> }) {
  const cart = useVisit();
  const items = cart.selected.map((s) => catalogue.bySlug.get(s));
  const lab = estimate(
    items.map((i) => i?.rate),
    "lab",
  );
  const warnings = overlaps(lab.tests);
  if (!cart.ready || !catalogue.ready)
    return (
      <p role="status">
        {catalogue.error ? <button onClick={catalogue.refresh}>Retry prices</button> : "Checking prices…"}
      </p>
    );
  return (
    <>
      <ul className="cart-lines">
        {cart.selected.map((s, i) => {
          const item = items[i],
            rate = item?.rate;
          return (
            <li key={s}>
              <div>
                <strong>{item?.name || "Unavailable item"}</strong>
                <small>{item?.meta}</small>
              </div>
              <div>
                {rate ? inr(rate.price_inr) : "Unavailable"}
                <button type="button" onClick={() => void cart.remove(s)} aria-label={"Remove " + item?.name}>
                  Remove
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      {cart.undo && (
        <button className="undo" type="button" onClick={() => void cart.restore()}>
          Undo removal
        </button>
      )}
      {warnings.length > 0 && (
        <p className="booking-note">{warnings.join(". ")}. Review these items before paying for both.</p>
      )}
      {lab.total !== null && (
        <dl className="cart-pricing">
          <div>
            <dt>Subtotal</dt>
            <dd>{inr(lab.subtotal)}</dd>
          </div>
          {lab.discount > 0 && (
            <div>
              <dt>Online lab discount</dt>
              <dd>−{inr(lab.discount)}</dd>
            </div>
          )}
          <div>
            <dt>Pay at the lab</dt>
            <dd>{inr(lab.total)}</dd>
          </div>
          <div>
            <dt>At home · Free collection</dt>
            <dd>{inr(lab.subtotal)}</dd>
          </div>
        </dl>
      )}
    </>
  );
}

function Contents() {
  const cart = useVisit();
  const catalogue = useBookingCatalogue();
  const close = () => cart.setOpen(false);
  return (
    <>
      <div className="cart-top">
        <h2>Your cart</h2>
        <button aria-label="Close cart" onClick={close}>
          <X />
        </button>
      </div>
      {cart.error && (
        <p role="alert">
          {cart.error} <button onClick={() => void cart.reload()}>Retry</button>
        </p>
      )}
      {cart.selected.length === 0 && <p>Your cart is empty.</p>}
      <CartLines catalogue={catalogue} />
      {cart.selected.length > 0 && (
        <Link className="nova-action" onClick={close} href="/book/?cart=1">
          Review cart <ArrowRight size={17} />
        </Link>
      )}
      <Link href="/tests/" className="cart-more" onClick={close}>
        {cart.selected.length ? "Add another test" : "Find a test"}
      </Link>
      {cart.selected.length > 1 && (
        <button className="cart-more" onClick={() => void cart.remove()}>
          Clear cart
        </button>
      )}
    </>
  );
}

export function CartButton() {
  const cart = useVisit();
  const dialog = useRef<HTMLDialogElement>(null);
  const path = usePathname();
  const count = cart.selected.length;
  useEffect(() => {
    if (cart.open) dialog.current?.showModal();
    else dialog.current?.close();
  }, [cart.open]);
  useEffect(() => {
    dialog.current?.close();
  }, [path]);
  return (
    <>
      <button
        className="cart-button"
        aria-label={"Cart, " + count + (count === 1 ? " item" : " items")}
        aria-haspopup="dialog"
        onClick={() => cart.setOpen(true)}
      >
        <ShoppingCart id="nova-cart-icon" size={21} aria-hidden />
        <span className="cart-label">Cart</span>
        <span className="cart-count">{count}</span>
      </button>
      <dialog
        ref={dialog}
        className="cart-drawer"
        aria-label="Your cart"
        onClose={() => cart.setOpen(false)}
        onClick={(e) => {
          if (e.target === dialog.current) cart.setOpen(false);
        }}
      >
        {cart.open && (
          <div>
            <span role="status" className="sr-only">{cart.message}</span>
            <Contents />
          </div>
        )}
      </dialog>
    </>
  );
}

export function CartFeedback() {
  const c = useVisit();
  return (
    <>
      <span role="status" className="sr-only">
        {!c.open && c.message}
      </span>
      {c.error && !c.open && (
        <div role="alert" className="cart-banner">
          {c.error} <button onClick={() => void c.reload(true)}>Retry</button>
        </div>
      )}
      {c.incoming && (
        <div role="status" className="cart-banner">
          There are {c.incoming.selected.length} items from your guest cart.
          <button onClick={() => void c.merge(true)}>Add to my cart</button>
          <button onClick={() => void c.merge(false)}>Keep account cart</button>
        </div>
      )}
    </>
  );
}

export function AccountLinks() {
  const { owner } = useVisit();
  return (
    <>
      <Link prefetch={false} href={owner ? "/patient/dashboard/" : "/reports/"}>
        My reports
      </Link>
      <Link prefetch={false} href={owner ? "/patient/account/" : "/patient/login/"}>
        {owner ? "My account" : "Sign in"}
      </Link>
    </>
  );
}
