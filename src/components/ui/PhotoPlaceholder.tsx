import { Camera } from "lucide-react";

export function PhotoPlaceholder({ label }: { label: string }) {
  return (
    <div className="flex min-h-48 items-center justify-center rounded-lg border border-dashed border-line-strong bg-surface-muted p-6 text-center">
      <div>
        <Camera className="mx-auto size-7 text-fg-subtle" aria-hidden="true" />
        <p className="mt-3 text-sm font-medium text-fg-muted">{label}</p>
      </div>
    </div>
  );
}
