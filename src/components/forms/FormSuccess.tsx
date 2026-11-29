"use client";

import { CheckCircle2, MessageCircle, Phone } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { Button } from "@/components/ds";
import { siteConfig } from "@/config/site";
import { getCallUrl, getWhatsappUrl } from "@/lib/utils";

/** Replaces a submitted form, takes focus so it is seen and announced. */
export function FormSuccess({
  title,
  children,
  onReset,
  resetLabel = "Send another request",
}: {
  title: string;
  children?: ReactNode;
  onReset: () => void;
  resetLabel?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, []);

  return (
    <div
      ref={ref}
      tabIndex={-1}
      role="status"
      className="rounded-lg border border-success-line bg-surface p-6 text-center shadow-xs outline-none sm:p-10"
    >
      <span className="mx-auto grid size-14 place-items-center rounded-full bg-success-soft text-success">
        <CheckCircle2 className="size-7" aria-hidden="true" />
      </span>
      <h2 className="mt-5 font-display text-display-md font-medium text-fg">{title}</h2>
      <div className="mx-auto mt-3 max-w-md text-[0.9375rem] leading-7 text-fg-muted">{children}</div>
      <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
        <Button href={getWhatsappUrl()} variant="secondary" icon={<MessageCircle />}>
          WhatsApp the lab
        </Button>
        <Button href={getCallUrl()} variant="secondary" icon={<Phone />}>
          {siteConfig.displayPhone}
        </Button>
      </div>
      <button type="button" onClick={onReset} className="mt-6 text-sm font-medium text-accent underline-offset-4 hover:underline">
        {resetLabel}
      </button>
    </div>
  );
}
