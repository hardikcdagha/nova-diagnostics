"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { patientSupabase as db } from "@/lib/supabase/patientClient";

type Contents = { selected: string[]; prices: Record<string, number>; draft?: Record<string, unknown> };
type Snapshot = { version: number; data: Contents };
const empty = (): Contents => ({ selected: [], prices: {} });
const storageKey = "nova.guestCart";
let memoryKey = "";
function guestKey() {
  try {
    const id = localStorage.getItem(storageKey);
    if (id) return id;
    memoryKey ||= crypto.randomUUID();
    localStorage.setItem(storageKey, memoryKey);
  } catch {
    memoryKey ||= crypto.randomUUID();
  }
  return memoryKey;
}
function forgetGuest() {
  memoryKey = "";
  try {
    localStorage.removeItem(storageKey);
  } catch {}
}
export function cartFlight(button: HTMLElement) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches || !button.isConnected) return;
  const cart = document.querySelector<HTMLElement>("#nova-cart-icon");
  if (!cart || !cart.animate) return;
  const a = button.getBoundingClientRect(),
    b = cart.getBoundingClientRect();
  if (!a.width || !b.width || b.top < 0 || b.bottom > innerHeight || a.bottom < 0 || a.top > innerHeight) return;
  const token = cart.cloneNode(true) as HTMLElement;
  token.removeAttribute("id");
  token.setAttribute("aria-hidden", "true");
  token.classList.add("cart-flight");
  document.body.append(token);
  const x = a.left + a.width / 2 - 8,
    y = a.top + a.height / 2 - 8,
    dx = b.left + b.width / 2 - 8 - x,
    dy = b.top + b.height / 2 - 8 - y;
  const frames = Array.from({ length: 17 }, (_, i) => {
    const t = i / 16;
    return {
      transform:
        "translate3d(" +
        (x + dx * t - 36 * Math.sin(Math.PI * t)) +
        "px," +
        (y + dy * t - 24 * Math.sin(Math.PI * t)) +
        "px,0)",
      opacity: i === 16 ? 0 : 1,
    };
  });
  const flight = token.animate(frames, { duration: 360, easing: "cubic-bezier(.32,.01,.28,1)" });
  const stop = () => flight.cancel();
  window.addEventListener("resize", stop);
  window.addEventListener("scroll", stop);
  void flight.finished
    .then(() => {
      if (cart.isConnected && button.isConnected)
        document
          .querySelector(".cart-count")
          ?.animate([{ transform: "scale(1)" }, { transform: "scale(1.1)" }, { transform: "scale(1)" }], 160);
    })
    .catch(() => {})
    .finally(() => {
      token.remove();
      window.removeEventListener("resize", stop);
      window.removeEventListener("scroll", stop);
    });
}

function useVisitState() {
  const path = usePathname();
  const enabled = !/^\/(admin|r|auth)(\/|$)/.test(path);
  const [owner, setOwner] = useState<string | null | undefined>();
  const [inquiry, setInquiry] = useState("");
  const [compare, setCompare] = useState<string[]>([]);
  const [filters, setFilters] = useState<Record<string, { query: string; category: string }>>({});
  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState(false);
  const [data, setData] = useState(empty);
  const [incoming, setIncoming] = useState<Contents | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [undo, setUndo] = useState<Contents | null>(null);
  const current = useRef<Snapshot>({ version: 0, data: empty() });
  const active = useRef<string | null | undefined>(undefined);
  const changes = useRef(Promise.resolve());
  const broadcast = useRef<BroadcastChannel | null>(null);
  const install = useCallback((snapshot: Snapshot) => {
    current.current = { version: snapshot.version, data: { ...empty(), ...snapshot.data } };
    setData(current.current.data);
    setReady(true);
  }, []);
  const reload = useCallback(
    async (checkGuest = false) => {
      const id = active.current;
      if (id === undefined) return;
      const start = current.current;
      const { data: stored, error: readError } = await db.rpc("nova_cart", { token: guestKey() });
      if (id !== active.current || start !== current.current) return;
      if (readError) {
        setError("Your cart couldn’t load. Please retry.");
        return;
      }
      if (stored.version !== start.version || start.version === 0) install(stored);
      setError("");
      if (id && checkGuest) {
        const { data: anon } = await db.rpc("nova_cart", { token: guestKey(), guest: true });
        if (active.current === id && anon?.data?.selected?.length) setIncoming(anon.data);
      }
    },
    [install],
  );
  useEffect(() => {
    if (!enabled) return;
    const bc = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("nova-cart-sync") : null;
    broadcast.current = bc;
    const sync = () => void changes.current.then(() => reload());
    if (bc) bc.onmessage = sync;
    window.addEventListener("focus", sync);
    window.addEventListener("pageshow", sync);
    const { data: sub } = db.auth.onAuthStateChange((event, session) => {
      const id = session?.user.id ?? null;
      if (active.current === id) return;
      if (event === "SIGNED_OUT" || active.current) {
        forgetGuest();
        try {
          sessionStorage.removeItem("nova.return");
        } catch {}
      }
      active.current = id;
      setOwner(id);
      setReady(false);
      setIncoming(null);
      setOpen(false);
      setMessage("");
      setUndo(null);
      setInquiry("");
      setFilters({});
      setCompare([]);
      current.current = { version: 0, data: empty() };
      setData(current.current.data);
      setTimeout(() => void reload(true), 0);
    });
    return () => {
      sub.subscription.unsubscribe();
      bc?.close();
      window.removeEventListener("focus", sync);
      window.removeEventListener("pageshow", sync);
      active.current = undefined;
    };
  }, [enabled, reload]);

  useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => setUndo(null), 6500);
    return () => clearTimeout(t);
  }, [undo]);
  const save = useCallback(
    (change: (previous: Contents) => Contents) => {
      const id = active.current;
      const job = changes.current
        .then(async () => {
          if (id !== active.current || id === undefined) return false;
          const old = current.current;
          const next = change(old.data);
          if (next === old.data) return true;
          const { data: stored, error: failed } = await db.rpc("nova_cart", {
            token: guestKey(),
            expected: old.version,
            changes: { ...next, owner: id },
          });
          if (id !== active.current) return false;
          if (failed) {
            const conflict = failed.message.includes("DRAFT_CHANGED");
            if (conflict) await reload();
            setError(
              conflict
                ? "Your cart changed elsewhere. Review it and try again."
                : "Couldn’t save your cart. Try again.",
            );
            return false;
          }
          install(stored);
          setUndo(null);
          setError("");
          broadcast.current?.postMessage("refresh");
          return true;
        })
        .catch(() => {
          setError("Couldn’t save your cart. Try again.");
          return false;
        });
      changes.current = job.then(() => {});
      return job;
    },
    [install, reload],
  );
  const setSelected = useCallback(
    (selected: string[], prices: Record<string, number> = {}) =>
      save(() => ({ selected: [...new Set(selected)], prices })),
    [save],
  );
  const add = useCallback(
    async (slug: string, price: number, name: string, button?: HTMLElement) => {
      let added = false;
      const success = await save((old) => {
        if (old.selected.includes(slug)) return old;
        added = true;
        return { selected: [...old.selected, slug], prices: { ...old.prices, [slug]: price } };
      });
      if (added && success) {
        setMessage(name + " added. " + current.current.data.selected.length + " in cart.");
        if (button) cartFlight(button);
      }
      return success;
    },
    [save],
  );
  const remove = async (slug?: string) => {
    let removed = empty();
    const ok = await save((old) => {
      removed = { selected: old.selected.filter((s) => !slug || s === slug), prices: old.prices };
      return { selected: slug ? old.selected.filter((s) => s !== slug) : [], prices: slug ? old.prices : {} };
    });
    if (ok) {
      setUndo(removed);
      setMessage("Removed from cart.");
    }
  };
  const merge = async (include: boolean) => {
    if (
      include &&
      incoming &&
      !(await save((old) => ({
        selected: [...new Set([...old.selected, ...incoming.selected])],
        prices: { ...incoming.prices, ...old.prices },
      })))
    )
      return;
    forgetGuest();
    setIncoming(null);
  };
  return {
    ...data,
    inquiry,
    setInquiry,
    owner,
    ready,
    add,
    remove,
    save,
    open,
    setOpen,
    error,
    reload,
    message,
    incoming,
    merge,
    undo,
    restore: async () => {
      if (
        undo &&
        (await save((old) => ({
          selected: [...new Set([...old.selected, ...undo.selected])],
          prices: { ...undo.prices, ...old.prices },
        })))
      ) {
        setUndo(null);
        setMessage("Removal undone. " + current.current.data.selected.length + " in cart.");
      }
    },
    setSelected,
    compare,
    setCompare,
    filters,
    setFilters,
  };
}

const VisitContext = createContext<ReturnType<typeof useVisitState> | null>(null);
export function VisitSelection({ children }: { children: ReactNode }) {
  const visit = useVisitState();
  return <VisitContext.Provider value={visit}>{children}</VisitContext.Provider>;
}
export function useVisit() {
  const visit = useContext(VisitContext);
  if (!visit) throw new Error("Missing VisitSelection");
  return visit;
}
