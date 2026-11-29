import { cn } from "@/lib/utils";

type SectionHeadingProps = {
  eyebrow?: string;
  title: string;
  description?: string;
  align?: "left" | "center";
  level?: "h1" | "h2";
  className?: string;
};

/** Eyebrow + serif title + supporting copy. Prefer SectionHeader from the ds kit in new code. */
export function SectionHeading({ eyebrow, title, description, align = "left", level = "h2", className }: SectionHeadingProps) {
  const TitleTag = level;

  return (
    <div className={cn("max-w-2xl", align === "center" && "mx-auto text-center", className)}>
      {eyebrow ? <p className="mb-3 text-xs font-semibold uppercase tracking-[0.14em] text-accent">{eyebrow}</p> : null}
      <TitleTag
        className={cn(
          "text-balance font-display font-medium text-fg",
          level === "h1" ? "text-display-xl" : "text-display-lg",
        )}
      >
        {title}
      </TitleTag>
      {description ? <p className="mt-4 text-pretty text-base leading-7 text-fg-muted md:text-lg md:leading-8">{description}</p> : null}
    </div>
  );
}
