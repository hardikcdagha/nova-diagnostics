import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

export type Breadcrumb = {
  label: string;
  href?: string;
};

export function Breadcrumbs({
  items,
  tone = "light",
  className,
}: {
  items: Breadcrumb[];
  tone?: "light" | "dark";
  className?: string;
}) {
  const isDark = tone === "dark";
  const all: Breadcrumb[] = [{ label: "Home", href: "/" }, ...items];

  return (
    <nav aria-label="Breadcrumb" className={cn("text-sm", className)}>
      <ol className={cn("flex flex-wrap items-center gap-1.5", isDark ? "text-ink-200" : "text-fg-subtle")}>
        {all.map((item, i) => {
          const last = i === all.length - 1;
          return (
            <li key={`${item.label}-${i}`} className="inline-flex items-center gap-1.5">
              {i > 0 ? <ChevronRight className="size-3.5 opacity-60" aria-hidden="true" /> : null}
              {item.href === "/" && !last ? <a href={item.href}>{item.label}</a> : item.href && !last ? (
                <Link href={item.href} className={cn("hover:underline", isDark ? "hover:text-white" : "hover:text-fg")}>
                  {item.label}
                </Link>
              ) : (
                <span aria-current={last ? "page" : undefined} className={cn("font-medium", isDark ? "text-white" : "text-fg-muted")}>
                  {item.label}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
