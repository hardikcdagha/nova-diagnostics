// The email sender expects a bare report URL and adds dl=1 to its download CTA.
// Staff previews must remain view-only. WhatsApp messages go straight to the PDF.
export function reportUrl(token: string) {
  return `https://www.novadiagnosticslab.com/r/?t=${encodeURIComponent(token)}`;
}

export function reportDownloadUrl(token: string) {
  return `${reportUrl(token)}&dl=1`;
}
