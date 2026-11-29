import type { ReactNode } from "react";
import { Breadcrumbs, type Breadcrumb } from "@/components/ui/Breadcrumbs";
import { cn } from "@/lib/utils";

/**
 * Top of every inner public page: breadcrumbs, eyebrow, serif title,
 * supporting copy, actions and an optional aside (image, card, facts).
 */
export function PageHeader({
  breadcrumbs,
  eyebrow,
  title,
  description,
  actions,
  aside,
  children,
  className,
}: {
  breadcrumbs: Breadcrumb[];
  eyebrow?: string;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  aside?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("border-b border-line bg-surface", className)}>
      <div className="mx-auto w-full max-w-[1200px] px-4 pb-12 pt-8 sm:px-6 md:pb-16 md:pt-10 lg:px-8">
        <Breadcrumbs items={breadcrumbs} />
        <div className={cn("mt-8 grid gap-10 md:mt-10", aside && "lg:grid-cols-[1.15fr_0.85fr] lg:items-end lg:gap-16")}>
          <div className="min-w-0 max-w-3xl">
            {eyebrow ? (
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent">{eyebrow}</p>
            ) : null}
            <h1 className="mt-4 text-balance font-display text-display-xl font-medium text-fg">{title}</h1>
            {description ? (
              <p className="mt-5 max-w-2xl text-pretty text-lg leading-8 text-fg-muted">{description}</p>
            ) : null}
            {actions ? <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap">{actions}</div> : null}
            {children}
          </div>
          {aside ? <div className="min-w-0">{aside}</div> : null}
        </div>
      </div>
    </section>
  );
}

/** Small key-value facts list used in page header asides. */
export function FactList({ items, className }: { items: Array<{ icon?: ReactNode; label: string; value: ReactNode }>; className?: string }) {
  return (
    <dl className={cn("divide-y divide-line overflow-hidden rounded-lg border border-line bg-canvas", className)}>
      {items.map((item) => (
        <div key={item.label} className="flex items-start gap-3 px-5 py-4">
          {item.icon ? (
            <span className="mt-0.5 text-accent [&_svg]:size-[1.125rem]" aria-hidden="true">
              {item.icon}
            </span>
          ) : null}
          <div className="min-w-0">
            <dt className="text-sm text-fg-subtle">{item.label}</dt>
            <dd className="mt-0.5 font-medium text-fg">{item.value}</dd>
          </div>
        </div>
      ))}
    </dl>
  );
}
