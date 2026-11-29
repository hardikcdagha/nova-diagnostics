import { ChevronDown } from "lucide-react";
import type { ComponentProps, ComponentPropsWithoutRef, ReactNode } from "react";
import { cn } from "@/lib/utils";

const control =
  "w-full rounded-md border border-line-input bg-surface px-3.5 text-[0.9375rem] text-fg shadow-xs outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-fg-subtle hover:border-ink-500 focus:border-focus focus:shadow-focus disabled:cursor-not-allowed disabled:bg-surface-muted disabled:text-fg-subtle aria-invalid:border-danger aria-invalid:focus:shadow-[0_0_0_3px_rgb(180_35_47/0.2)]";

/** Ids a Field gives its control, so label, hint and error stay connected. */
export function fieldIds(id: string) {
  return { id, hintId: `${id}-hint`, errorId: `${id}-error` };
}

/** aria-describedby value for a control inside a Field. */
export function describedBy(id: string, { hint, error }: { hint?: ReactNode; error?: ReactNode }) {
  const ids = [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean);
  return ids.length ? ids.join(" ") : undefined;
}

/**
 * Label + control + hint + error. Pass the same `id` to the control and use
 * `describedBy(id, { hint, error })` for its aria-describedby.
 */
export function Field({
  id,
  label,
  hint,
  error,
  required,
  optional,
  className,
  children,
}: {
  id: string;
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  required?: boolean;
  optional?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <label htmlFor={id} className="text-sm font-medium text-fg">
        {label}
        {required ? (
          <span className="ml-0.5 text-danger" aria-hidden="true">
            *
          </span>
        ) : null}
        {optional ? <span className="ml-1.5 font-normal text-fg-subtle">(optional)</span> : null}
      </label>
      {children}
      {hint && !error ? (
        <p id={`${id}-hint`} className="text-sm text-fg-subtle">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="text-sm font-medium text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/* React 19 passes ref as a normal prop, so these accept one for focus management. */
export function Input({ className, ...rest }: ComponentProps<"input">) {
  return <input className={cn(control, "min-h-11 py-2.5", className)} {...rest} />;
}

export function Textarea({ className, rows = 4, ...rest }: ComponentProps<"textarea">) {
  return <textarea rows={rows} className={cn(control, "min-h-24 resize-y py-2.5 leading-6", className)} {...rest} />;
}

export function Select({ className, children, ...rest }: ComponentProps<"select">) {
  return (
    <div className="relative">
      <select className={cn(control, "min-h-11 appearance-none py-2.5 pr-10", className)} {...rest}>
        {children}
      </select>
      <ChevronDown
        aria-hidden="true"
        className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle"
      />
    </div>
  );
}

export function Checkbox({
  label,
  description,
  className,
  id,
  ...rest
}: Omit<ComponentPropsWithoutRef<"input">, "type"> & { id: string; label: ReactNode; description?: ReactNode }) {
  return (
    <div className={cn("flex items-start gap-3", className)}>
      <input
        id={id}
        type="checkbox"
        className="mt-0.5 size-[1.125rem] shrink-0 cursor-pointer rounded-xs border-line-input accent-[var(--color-accent)]"
        {...rest}
      />
      <label htmlFor={id} className="cursor-pointer text-sm leading-6 text-fg">
        {label}
        {description ? <span className="block text-fg-subtle">{description}</span> : null}
      </label>
    </div>
  );
}
