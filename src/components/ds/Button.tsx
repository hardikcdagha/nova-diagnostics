import Link from "next/link";
import { Loader2 } from "lucide-react";
import type { ComponentPropsWithoutRef, ReactNode } from "react";
import { cn } from "@/lib/utils";

export type ButtonVariant =
  | "primary"
  | "accent"
  | "secondary"
  | "ghost"
  | "danger"
  | "link"
  /** White button for dark (ink) sections. */
  | "inverse"
  /** Outlined button for dark (ink) sections. */
  | "inverse-outline"
  /** A third filled colour (amber) for when two filled buttons sit together. */
  | "warm";
export type ButtonSize = "sm" | "md" | "lg";

const base =
  "inline-flex shrink-0 select-none items-center justify-center gap-2 whitespace-nowrap font-semibold [&_svg]:shrink-0 transition-[background-color,border-color,color,box-shadow] duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50";

const variants: Record<ButtonVariant, string> = {
  primary: "border border-primary bg-primary text-fg-inverse shadow-sm hover:border-primary-hover hover:bg-primary-hover",
  accent: "border border-accent bg-accent text-fg-inverse shadow-sm hover:border-accent-hover hover:bg-accent-hover",
  secondary: "border border-line-strong bg-surface text-fg shadow-xs hover:border-ink-300 hover:bg-surface-muted",
  ghost: "border border-transparent bg-transparent text-fg-muted hover:bg-surface-muted hover:text-fg",
  danger: "border border-danger bg-danger text-fg-inverse shadow-sm hover:bg-[#9a1c27]",
  inverse: "border border-white bg-white text-ink-950 shadow-sm hover:border-teal-50 hover:bg-teal-50",
  "inverse-outline": "border border-white/25 bg-white/5 text-fg-inverse hover:border-white/45 hover:bg-white/10",
  warm: "border border-amber-700 bg-amber-700 text-fg-inverse shadow-sm hover:border-amber-800 hover:bg-amber-800",
  link: "border-0 bg-transparent p-0 text-accent underline-offset-4 hover:text-accent-hover hover:underline",
};

const sizes: Record<ButtonSize, string> = {
  sm: "min-h-9 rounded-sm px-3 text-sm [&_svg]:size-4",
  md: "min-h-11 rounded-md px-4 text-[0.9375rem] [&_svg]:size-[1.125rem]",
  lg: "min-h-12 rounded-md px-6 text-base [&_svg]:size-5",
};

export function buttonClasses({
  variant = "primary",
  size = "md",
  block = false,
  className,
}: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  block?: boolean;
  className?: string;
} = {}) {
  return cn(base, variants[variant], variant !== "link" && sizes[size], block && "w-full", className);
}

type CommonProps = {
  variant?: ButtonVariant;
  size?: ButtonSize;
  block?: boolean;
  /** Icon shown before the label. */
  icon?: ReactNode;
  /** Icon shown after the label. */
  trailingIcon?: ReactNode;
  loading?: boolean;
  children?: ReactNode;
  className?: string;
};

type ButtonAsButton = CommonProps &
  Omit<ComponentPropsWithoutRef<"button">, keyof CommonProps> & { href?: undefined };

type ButtonAsLink = CommonProps &
  Omit<ComponentPropsWithoutRef<"a">, keyof CommonProps> & { href: string; external?: boolean };

export type ButtonProps = ButtonAsButton | ButtonAsLink;

function Content({ icon, trailingIcon, loading, children }: Pick<CommonProps, "icon" | "trailingIcon" | "loading" | "children">) {
  return (
    <>
      {loading ? <Loader2 className="animate-spin" aria-hidden="true" /> : icon}
      {children}
      {trailingIcon}
    </>
  );
}

/**
 * The one button. Renders a <button>, or a link when `href` is given
 * (internal paths use next/link; tel:, mailto:, http and `external` use <a>).
 */
export function Button(props: ButtonProps) {
  const { variant, size, block, icon, trailingIcon, loading, children, className, ...rest } = props;
  const classes = buttonClasses({ variant, size, block, className });
  const content = (
    <Content icon={icon} trailingIcon={trailingIcon} loading={loading}>
      {children}
    </Content>
  );

  if (typeof rest.href === "string") {
    const { href, external, ...anchorProps } = rest as Omit<ButtonAsLink, keyof CommonProps>;
    const isExternal = href === "/" || external || /^(https?:|tel:|mailto:|sms:)/.test(href);
    if (!isExternal) {
      return (
        <Link href={href} className={classes} {...anchorProps}>
          {content}
        </Link>
      );
    }
    const newTab = /^https?:/.test(href);
    return (
      <a
        href={href}
        className={classes}
        {...(newTab ? { target: "_blank", rel: "noopener noreferrer" } : {})}
        {...anchorProps}
      >
        {content}
      </a>
    );
  }

  const { type, disabled, ...buttonProps } = rest as Omit<ButtonAsButton, keyof CommonProps>;
  return (
    <button
      type={type ?? "button"}
      className={classes}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...buttonProps}
    >
      {content}
    </button>
  );
}

/** Square icon-only button. `label` is required so screen readers can name it. */
export function IconButton({
  label,
  icon,
  variant = "ghost",
  size = "md",
  className,
  type,
  ...rest
}: Omit<ComponentPropsWithoutRef<"button">, "children"> & {
  label: string;
  icon: ReactNode;
  variant?: Exclude<ButtonVariant, "link">;
  size?: ButtonSize;
}) {
  const box = size === "sm" ? "size-9 rounded-sm [&_svg]:size-4" : size === "lg" ? "size-12 rounded-md [&_svg]:size-5" : "size-11 rounded-md [&_svg]:size-[1.125rem]";
  return (
    <button
      type={type ?? "button"}
      aria-label={label}
      title={label}
      className={cn(base, variants[variant], box, "p-0", className)}
      {...rest}
    >
      {icon}
    </button>
  );
}
