import { Info } from "lucide-react";

export function DisclaimerBox({ children }: { children?: React.ReactNode }) {
  return (
    <div role="note" className="flex gap-3 rounded-md border border-line bg-surface-muted p-5 text-sm leading-6 text-fg-muted">
      <Info className="mt-0.5 size-[1.125rem] shrink-0 text-fg-subtle" aria-hidden="true" />
      <div>
        <p className="font-semibold text-fg">Medical information</p>
        <p className="mt-1">
          {children ??
            "Information on this website is for general awareness only and should not replace advice from a qualified doctor."}
        </p>
      </div>
    </div>
  );
}
