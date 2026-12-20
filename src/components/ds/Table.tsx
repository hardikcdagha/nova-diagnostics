import type { ComponentPropsWithoutRef } from "react";
import { cn } from "@/lib/utils";

/** Data table for staff screens. Scrolls sideways on small screens instead of breaking layout. */
export function Table({ className, ...rest }: ComponentPropsWithoutRef<"table">) {
  return (
    <div className="table-scroll w-full overflow-x-auto">
      <table className={cn("w-full border-collapse text-left text-sm", className)} {...rest} />
    </div>
  );
}

export function THead({ className, ...rest }: ComponentPropsWithoutRef<"thead">) {
  return <thead className={cn("border-b border-line bg-surface-muted/60", className)} {...rest} />;
}

export function TBody({ className, ...rest }: ComponentPropsWithoutRef<"tbody">) {
  return <tbody className={cn("divide-y divide-line", className)} {...rest} />;
}

export function TR({
  className,
  selected,
  interactive,
  ...rest
}: ComponentPropsWithoutRef<"tr"> & { selected?: boolean; interactive?: boolean }) {
  return (
    <tr
      aria-selected={selected || undefined}
      className={cn(
        "transition-colors",
        interactive && "cursor-pointer hover:bg-surface-muted/70",
        selected && "bg-teal-50/70 hover:bg-teal-50",
        className,
      )}
      {...rest}
    />
  );
}

export function TH({ className, scope = "col", ...rest }: ComponentPropsWithoutRef<"th">) {
  return (
    <th
      scope={scope}
      className={cn("whitespace-nowrap px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-fg-subtle", className)}
      {...rest}
    />
  );
}

export function TD({ className, ...rest }: ComponentPropsWithoutRef<"td">) {
  return <td className={cn("px-4 py-3 align-middle text-fg", className)} {...rest} />;
}
