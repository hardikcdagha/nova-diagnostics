// Reserve a tab in the click handler while the browser still has a user gesture.
// Both displays use a blank document so no token, signed URL or report data is
// stored in navigation history. All variable content is assigned as text or a File.
function previewWindow(inline: boolean) {
  let tab: Window | null = null;
  if (!inline) {
    try {
      tab = window.open("about:blank", "_blank");
    } catch {
      /* In-app browser */
    }
  }
  let dialog: HTMLDialogElement | undefined;
  if (!tab || tab.closed) {
    dialog = document.createElement("dialog");
    dialog.setAttribute("aria-label", "Your PDF report");
    dialog.style.cssText =
      "padding:0;border:0;max-width:none;max-height:none;width:100%;height:100%;background:#281a22";
    const frame = document.createElement("iframe");
    frame.title = "Your PDF report";
    frame.style.cssText = "width:100%;height:100%;border:0;display:block";
    dialog.append(frame);
    dialog.onclose = () => dialog?.remove();
    document.body.append(dialog);
    dialog.showModal();
    tab = frame.contentWindow;
  }
  if (!tab) {
    dialog?.close();
    throw new Error("Preview unavailable");
  }
  tab.opener = null;
  const view = tab as Window & typeof globalThis;
  const doc = view.document;
  const active = () => {
    try {
      return !view.closed && view.document === doc && (!dialog || dialog.open);
    } catch {
      return false;
    }
  };
  const close = () => {
    if (!active()) return;
    if (dialog) dialog.close();
    else view.close();
  };
  doc.documentElement.lang = "en";
  doc.head.innerHTML = `<meta name="referrer" content="no-referrer">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>Report · Nova Diagnostics</title>
    <style>
      *{box-sizing:border-box}body{margin:0;background:#271920;color:#fff6ed;font:16px/1.4 system-ui,sans-serif}
      header,nav{display:flex;align-items:center;justify-content:center;gap:10px;flex-wrap:wrap}
      header{justify-content:space-between;padding:12px max(12px,4vw);background:#35222c;border-bottom:1px solid #674951}
      a,button{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:8px 16px;font:inherit;font-weight:550;color:inherit;border-radius:30px;cursor:pointer;background:none;border:1px solid #9e737b;text-decoration:none}
      [hidden]{display:none!important}button:disabled{opacity:.45;cursor:default}
      #save{background:#f7b59c;color:#271920;border-color:transparent}
      main{margin:auto;max-width:980px;padding:12px;text-align:center}
      canvas{display:block;width:100%;height:auto;margin:12px auto;background:white}
      p{margin:10px auto;color:#e5cfc9;font-size:14px}small{display:block;font-weight:500}
      @media(max-width:490px){a,button{font-size:14px;padding:8px 12px}header{gap:6px}main{padding:8px}}
    </style>`;
  doc.body.innerHTML = `<header><strong>Nova Diagnostics</strong>
    <nav><a id="save" hidden>Save PDF</a><button id="close">Close</button></nav></header>
    <main><p id="status" role="status">Preparing your report…</p>
    <nav id="pages" hidden><button id="prev">Previous</button><span id="count" aria-live="polite"></span><button id="next">Next</button></nav>
    <canvas hidden></canvas><nav><a id="native" hidden>Open original PDF</a><button id="share" hidden>Share or save</button></nav></main>`;
  doc.querySelector("#close")!.addEventListener("click", close);
  function show(file: File) {
    if (!active()) return;
    // The preview owns its blob URL. Closing the originating page won't break Save.
    const href = view.URL.createObjectURL(file);
    const save = doc.querySelector<HTMLAnchorElement>("#save")!;
    const original = doc.querySelector<HTMLAnchorElement>("#native")!;
    save.href = original.href = href;
    save.download = file.name;
    save.hidden = original.hidden = false;
    const status = doc.querySelector("#status")!;
    status.textContent = "Opening your PDF… If the download doesn’t start, choose Save PDF.";
    view.addEventListener("pagehide", (event) => {
      if (!event.persisted) view.URL.revokeObjectURL(href);
    });
    // Saving is independent of the PDF rendering engine, including when offline.
    save.click();
    const script = doc.createElement("script");
    script.type = "module";
    script.src = location.origin + "/report-viewer.mjs";
    script.referrerPolicy = "no-referrer";
    script.onerror = () => {
      status.textContent = "Preview unavailable. Open the original PDF or choose Save PDF.";
    };
    doc.body.append(script);
  }
  return { close, show };
}

export async function openReportPdf(reportNumber: string, getUrl: () => Promise<string>, inline = false) {
  const preview = previewWindow(inline);
  try {
    const url = await getUrl();
    if (!url) throw new Error("Missing report");
    const response = await fetch(url, {
      credentials: "omit",
      cache: "no-store",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.timeout(60000),
    });
    if (!response.ok) throw new Error("Report unavailable");
    const blob = await response.blob();
    if (!(await blob.slice(0, 1024).text()).includes("%PDF-")) throw new Error("Invalid PDF");
    const name = reportNumber.replace(/[^a-zA-Z0-9_-]/g, "-");
    preview.show(new File([blob], `Nova-Diagnostics-${name}.pdf`, { type: "application/pdf" }));
  } catch (error) {
    preview.close();
    throw error;
  }
}
