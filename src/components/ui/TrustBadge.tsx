import type { LucideIcon } from "lucide-react";

type TrustBadgeProps = {
  icon: LucideIcon;
  label: string;
  description?: string;
};

export function TrustBadge({ icon: Icon, label, description }: TrustBadgeProps) {
  return (
    <div className="flex items-start gap-3 rounded-md border border-line bg-surface p-4">
      <span className="grid size-10 shrink-0 place-items-center rounded-md bg-teal-50 text-accent">
        <Icon className="size-5" aria-hidden="true" />
      </span>
      <span>
        <span className="block text-sm font-semibold text-fg">{label}</span>
        {description ? <span className="mt-1 block text-sm leading-5 text-fg-muted">{description}</span> : null}
      </span>
    </div>
  );
}
