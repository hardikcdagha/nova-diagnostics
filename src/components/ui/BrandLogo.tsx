import Image from "next/image";
import Link from "next/link";
import { cn } from "@/lib/utils";

type BrandLogoProps = {
  variant?: "header" | "footer" | "feature";
  className?: string;
};

export function BrandLogo({ variant = "header", className }: BrandLogoProps) {
  if (variant === "header") {
    const logo = (
      <span
        className={cn("inline-flex flex-col items-start", className)}
        role="img"
        aria-label="Nova Diagnostics, Committed to Care!"
      >
        <span className="relative block h-8 w-[130px] sm:h-9 sm:w-[158px]">
          <Image
            src="/images/nova-logo.jpg"
            alt="NOVA"
            fill
            sizes="(min-width: 640px) 158px, 130px"
            className="object-contain object-left mix-blend-multiply"
            priority
            unoptimized
          />
        </span>
        <span
          aria-hidden="true"
          className="mt-1 block text-[10px] font-medium uppercase leading-none tracking-[0.34em] text-fg-muted sm:text-[11px]"
        >
          Diagnostics
        </span>
        {/* The lab's slogan: always shown, phones included. */}
        <span aria-hidden="true" className="mt-1.5 flex items-center gap-1.5 text-[9px] leading-none tracking-[0.06em] text-fg-subtle sm:text-[10px]">
          <span className="h-px w-4 bg-line-strong sm:w-5" />
          Committed to Care!
          <span className="h-px w-4 bg-line-strong sm:w-5" />
        </span>
      </span>
    );

    return (
      <Link href="/" aria-label="Nova Diagnostics home" className="inline-flex">
        {logo}
      </Link>
    );
  }

  /* footer and feature — use the full stacked logo PNG */
  const sizes =
    variant === "feature"
      ? "(min-width: 640px) 260px, 220px"
      : "160px";
  const boxSize =
    variant === "feature"
      ? "w-[220px] sm:w-[260px]"
      : "w-[160px]";

  const logo = (
    <span
      className={cn("inline-block", boxSize, className)}
      role="img"
      aria-label="Nova Diagnostics – Committed to Care!"
    >
      <Image
        src="/images/nova-logo-cropped.webp"
        alt="Nova Diagnostics – Committed to Care!"
        width={2000}
        height={2000}
        sizes={sizes}
        className="w-full object-contain mix-blend-multiply"
        unoptimized
      />
    </span>
  );

  if (variant === "feature") {
    return logo;
  }

  return (
    <Link href="/" aria-label="Nova Diagnostics home" className="inline-flex">
      {logo}
    </Link>
  );
}
