import { PublicFrame } from "@/components/layout/PublicFrame";
import { siteConfig } from "@/config/site";

export function PatientShell({ children, label = "Patient portal" }: { children: React.ReactNode; label?: string }) {
  return <PublicFrame patientLabel={label}>{children}</PublicFrame>;
}

/** "Need help?" strip with WhatsApp and call, used under report cards. */
export function PatientHelp({ message = "Hello Nova Diagnostics, I need help with my report." }: { message?: string }) {
  const wa = `https://wa.me/${siteConfig.whatsappNumber}?text=${encodeURIComponent(message)}`;
  return (
    <div className="flex flex-col items-center gap-3 text-center">
      <p className="text-sm text-fg-subtle">Need help? The lab team can share your report directly.</p>
      <div className="flex flex-wrap justify-center gap-2">
        <a
          href={wa}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-10 items-center gap-2 rounded-md border border-line-strong bg-surface px-4 text-sm font-semibold text-fg shadow-xs hover:bg-surface-muted"
        >
          WhatsApp the lab
        </a>
        <a
          href={`tel:${siteConfig.phone}`}
          className="inline-flex min-h-10 items-center gap-2 rounded-md border border-line-strong bg-surface px-4 text-sm font-semibold text-fg shadow-xs hover:bg-surface-muted"
        >
          Call {siteConfig.displayPhone}
        </a>
      </div>
    </div>
  );
}
