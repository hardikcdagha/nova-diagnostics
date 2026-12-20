import type { ComponentPropsWithoutRef, ElementType, ReactNode } from "react";
import { cn } from "@/lib/utils";

/* ---------- Layout ---------- */

export function Container({
  size = "page",
  className,
  ...rest
}: ComponentPropsWithoutRef<"div"> & { size?: "narrow" | "page" | "wide" }) {
  const width = size === "narrow" ? "max-w-3xl" : size === "wide" ? "max-w-[1400px]" : "max-w-[1200px]";
  return <div className={cn("mx-auto w-full px-4 sm:px-6 lg:px-8", width, className)} {...rest} />;
}

export function Section({
  tone = "canvas",
  spacing = "lg",
  className,
  ...rest
}: ComponentPropsWithoutRef<"section"> & {
  tone?: "canvas" | "surface" | "muted" | "ink";
  spacing?: "sm" | "md" | "lg";
}) {
  const tones = {
    canvas: "bg-canvas",
    surface: "bg-surface",
    muted: "bg-surface-muted",
    ink: "bg-ink-950 text-fg-inverse",
  } as const;
  const pad = spacing === "sm" ? "py-10 sm:py-12" : spacing === "md" ? "py-14 sm:py-16" : "py-16 sm:py-24";
  return <section className={cn(tones[tone], pad, className)} {...rest} />;
}

export function Eyebrow({ className, ...rest }: ComponentPropsWithoutRef<"p">) {
  return (
    <p
      className={cn("text-xs font-semibold uppercase tracking-[0.14em] text-accent", className)}
      {...rest}
    />
  );
}

/** Section title block: eyebrow, serif heading, supporting copy. */
export function SectionHeader({
  eyebrow,
  title,
  description,
  as: Heading = "h2",
  align = "left",
  size = "lg",
  actions,
  className,
}: {
  eyebrow?: string;
  title: ReactNode;
  description?: ReactNode;
  as?: "h1" | "h2" | "h3";
  align?: "left" | "center";
  size?: "md" | "lg" | "xl";
  actions?: ReactNode;
  className?: string;
}) {
  const sizeClass = size === "xl" ? "text-display-xl" : size === "md" ? "text-display-md" : "text-display-lg";
  return (
    <div
      className={cn(
        "flex flex-col gap-6",
        align === "center" ? "items-center text-center" : "md:flex-row md:items-end md:justify-between",
        className,
      )}
    >
      <div className={cn("max-w-2xl", align === "center" && "mx-auto")}>
        {eyebrow ? <Eyebrow className="mb-3">{eyebrow}</Eyebrow> : null}
        <Heading className={cn("text-balance font-display font-medium text-fg", sizeClass)}>{title}</Heading>
        {description ? (
          <p className="mt-4 text-pretty text-base leading-7 text-fg-muted sm:text-lg sm:leading-8">{description}</p>
        ) : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap gap-3">{actions}</div> : null}
    </div>
  );
}

/* ---------- Card ---------- */

export function Card<T extends ElementType = "div">({
  as,
  interactive = false,
  padded = true,
  className,
  ...rest
}: {
  as?: T;
  interactive?: boolean;
  padded?: boolean;
  className?: string;
} & Omit<ComponentPropsWithoutRef<T>, "as" | "className">) {
  const Tag = (as ?? "div") as ElementType;
  return (
    <Tag
      data-card=""
      className={cn(
        "rounded-lg border border-line bg-surface shadow-xs",
        padded && "p-5 sm:p-6",
        interactive &&
          "transition-[border-color,box-shadow] duration-150 hover:border-line-strong hover:shadow-md focus-within:border-line-strong",
        className,
      )}
      {...rest}
    />
  );
}

export function CardHeader({
  title,
  description,
  actions,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex items-start justify-between gap-4 border-b border-line px-5 py-4 sm:px-6", className)}>
      <div className="min-w-0">
        <h2 className="text-[0.9375rem] font-semibold text-fg">{title}</h2>
        {description ? <p className="mt-0.5 text-sm text-fg-subtle">{description}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </div>
  );
}

/* ---------- Badge ---------- */

export type Tone = "neutral" | "accent" | "success" | "warning" | "danger" | "info";

const badgeTones: Record<Tone, string> = {
  neutral: "border-line bg-surface-muted text-fg-muted",
  accent: "border-teal-200 bg-teal-50 text-teal-800",
  success: "border-success-line bg-success-soft text-success",
  warning: "border-warning-line bg-warning-soft text-warning",
  danger: "border-danger-line bg-danger-soft text-danger",
  info: "border-info-line bg-info-soft text-info",
};

const dotTones: Record<Tone, string> = {
  neutral: "bg-fg-subtle",
  accent: "bg-teal-500",
  success: "bg-success",
  warning: "bg-[#c27c0e]",
  danger: "bg-danger",
  info: "bg-info",
};

export function Badge({
  tone = "neutral",
  dot = false,
  className,
  children,
}: {
  tone?: Tone;
  dot?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium",
        badgeTones[tone],
        className,
      )}
    >
      {dot ? <span aria-hidden="true" className={cn("size-1.5 rounded-full", dotTones[tone])} /> : null}
      {children}
    </span>
  );
}

/* ---------- Stat ---------- */

export function Stat({
  label,
  value,
  hint,
  icon,
  tone = "neutral",
  className,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon?: ReactNode;
  tone?: "neutral" | "warning" | "danger";
  className?: string;
}) {
  return (
    <Card className={cn("flex flex-col gap-3", className)}>
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-medium text-fg-muted">{label}</p>
        {icon ? (
          <span className="grid size-8 place-items-center rounded-sm bg-surface-muted text-fg-subtle [&_svg]:size-4" aria-hidden="true">
            {icon}
          </span>
        ) : null}
      </div>
      <p
        className={cn(
          "tabular text-3xl font-semibold tracking-tight",
          tone === "danger" ? "text-danger" : tone === "warning" ? "text-warning" : "text-fg",
        )}
      >
        {value}
      </p>
      {hint ? <p className="text-sm text-fg-subtle">{hint}</p> : null}
    </Card>
  );
}

/* ---------- Empty and loading ---------- */

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: ReactNode;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center px-6 py-14 text-center", className)}>
      {icon ? (
        <span className="mb-4 grid size-12 place-items-center rounded-full bg-surface-muted text-fg-subtle [&_svg]:size-5" aria-hidden="true">
          {icon}
        </span>
      ) : null}
      <p className="text-base font-semibold text-fg">{title}</p>
      {description ? <p className="mt-1.5 max-w-sm text-sm leading-6 text-fg-subtle">{description}</p> : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn("animate-pulse rounded-sm bg-surface-sunken", className)} />;
}

export function Divider({ className }: { className?: string }) {
  return <hr className={cn("border-0 border-t border-line", className)} />;
}
