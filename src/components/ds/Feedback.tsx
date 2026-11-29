"use client";

import {
  AlertTriangle,
  CheckCircle2,
  Info,
  X,
  XCircle,
} from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { cn } from "@/lib/utils";
import { Button } from "./Button";

type FeedbackTone = "info" | "success" | "warning" | "danger";

const toneStyles: Record<FeedbackTone, { box: string; icon: string; Icon: typeof Info }> = {
  info: { box: "border-info-line bg-info-soft", icon: "text-info", Icon: Info },
  success: { box: "border-success-line bg-success-soft", icon: "text-success", Icon: CheckCircle2 },
  warning: { box: "border-warning-line bg-warning-soft", icon: "text-warning", Icon: AlertTriangle },
  danger: { box: "border-danger-line bg-danger-soft", icon: "text-danger", Icon: XCircle },
};

/* ---------- Alert ---------- */

/** Inline message. Errors and warnings are announced to screen readers. */
export function Alert({
  tone = "info",
  title,
  children,
  action,
  onDismiss,
  className,
}: {
  tone?: FeedbackTone;
  title?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  onDismiss?: () => void;
  className?: string;
}) {
  const { box, icon, Icon } = toneStyles[tone];
  const urgent = tone === "danger" || tone === "warning";
  return (
    <div
      role={urgent ? "alert" : "status"}
      className={cn("flex items-start gap-3 rounded-md border px-4 py-3 text-sm text-fg", box, className)}
    >
      <Icon className={cn("mt-0.5 size-[1.125rem] shrink-0", icon)} aria-hidden="true" />
      <div className="min-w-0 flex-1 leading-6">
        {title ? <p className="font-semibold">{title}</p> : null}
        {children ? <div className={title ? "text-fg-muted" : undefined}>{children}</div> : null}
        {action ? <div className="mt-2">{action}</div> : null}
      </div>
      {onDismiss ? (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss message"
          className="-m-1 rounded-sm p-1 text-fg-subtle hover:bg-black/5 hover:text-fg"
        >
          <X className="size-4" />
        </button>
      ) : null}
    </div>
  );
}

/* ---------- Toasts ---------- */

type Toast = {
  id: number;
  tone: FeedbackTone;
  title: string;
  description?: string;
  /** Optional inline action, e.g. Undo. */
  action?: { label: string; onClick: () => void };
};
type ToastInput = Omit<Toast, "id">;

type FeedbackContextValue = {
  toast: (t: ToastInput) => void;
  confirm: (options: ConfirmOptions) => Promise<boolean>;
};

const FeedbackContext = createContext<FeedbackContextValue | null>(null);

/** Toasts and confirm dialogs. Wrap a portal (staff, patient) once. */
export function useFeedback() {
  const ctx = useContext(FeedbackContext);
  if (!ctx) throw new Error("useFeedback must be used inside <FeedbackProvider>");
  return ctx;
}

/* ---------- Confirm dialog ---------- */

export type ConfirmOptions = {
  title: string;
  description?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** "danger" styles the confirm button red, for deletes and revokes. */
  tone?: "default" | "danger";
};

type PendingConfirm = ConfirmOptions & { resolve: (ok: boolean) => void };

function ConfirmDialog({ pending, onClose }: { pending: PendingConfirm | null; onClose: (ok: boolean) => void }) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (pending && !dialog.open) dialog.showModal();
    if (!pending && dialog.open) dialog.close();
  }, [pending]);

  return (
    <dialog
      ref={ref}
      aria-labelledby="confirm-title"
      aria-describedby={pending?.description ? "confirm-description" : undefined}
      onCancel={(e) => {
        e.preventDefault();
        onClose(false);
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose(false);
      }}
      className="m-auto w-[min(100%-2rem,28rem)] rounded-lg border border-line bg-surface p-0 text-fg shadow-lg backdrop:bg-ink-950/40 backdrop:backdrop-blur-[2px] open:animate-fade-in"
    >
      {pending ? (
        <div className="p-6">
          <h2 id="confirm-title" className="text-lg font-semibold text-fg">
            {pending.title}
          </h2>
          {pending.description ? (
            <div id="confirm-description" className="mt-2 text-sm leading-6 text-fg-muted">
              {pending.description}
            </div>
          ) : null}
          <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={() => onClose(false)} autoFocus>
              {pending.cancelLabel ?? "Cancel"}
            </Button>
            <Button variant={pending.tone === "danger" ? "danger" : "primary"} onClick={() => onClose(true)}>
              {pending.confirmLabel ?? "Confirm"}
            </Button>
          </div>
        </div>
      ) : null}
    </dialog>
  );
}

export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [pending, setPending] = useState<PendingConfirm | null>(null);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => {
    setToasts((list) => list.filter((t) => t.id !== id));
  }, []);

  const toast = useCallback(
    (t: ToastInput) => {
      const id = nextId.current++;
      setToasts((list) => [...list.slice(-3), { ...t, id }]);
      const ms = t.tone === "danger" || t.action ? 8000 : 4500;
      window.setTimeout(() => dismiss(id), ms);
    },
    [dismiss],
  );

  const confirm = useCallback(
    (options: ConfirmOptions) =>
      new Promise<boolean>((resolve) => {
        setPending((prev) => {
          prev?.resolve(false);
          return { ...options, resolve };
        });
      }),
    [],
  );

  const closeConfirm = useCallback(
    (ok: boolean) => {
      pending?.resolve(ok);
      setPending(null);
    },
    [pending],
  );

  const value = useMemo(() => ({ toast, confirm }), [toast, confirm]);

  return (
    <FeedbackContext.Provider value={value}>
      {children}
      <ConfirmDialog pending={pending} onClose={closeConfirm} />
      <div
        aria-live="polite"
        aria-relevant="additions"
        className="pointer-events-none fixed inset-x-0 bottom-0 z-[60] flex flex-col items-center gap-2 p-4 sm:bottom-4 sm:right-4 sm:left-auto sm:items-end"
      >
        {toasts.map((t) => {
          const { icon, Icon } = toneStyles[t.tone];
          return (
            <div
              key={t.id}
              role={t.tone === "danger" ? "alert" : "status"}
              className="pointer-events-auto flex w-full max-w-sm animate-toast-in items-start gap-3 rounded-md border border-line bg-surface px-4 py-3 text-sm shadow-lg"
            >
              <Icon className={cn("mt-0.5 size-[1.125rem] shrink-0", icon)} aria-hidden="true" />
              <div className="min-w-0 flex-1 leading-6">
                <p className="font-semibold text-fg">{t.title}</p>
                {t.description ? <p className="text-fg-muted">{t.description}</p> : null}
              </div>
              {t.action ? (
                <button
                  type="button"
                  onClick={() => {
                    t.action?.onClick();
                    dismiss(t.id);
                  }}
                  className="-my-1 shrink-0 rounded-sm px-2 py-1 text-sm font-semibold text-accent hover:bg-teal-50"
                >
                  {t.action.label}
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => dismiss(t.id)}
                aria-label="Dismiss notification"
                className="-m-1 rounded-sm p-1 text-fg-subtle hover:bg-surface-muted hover:text-fg"
              >
                <X className="size-4" />
              </button>
            </div>
          );
        })}
      </div>
    </FeedbackContext.Provider>
  );
}
