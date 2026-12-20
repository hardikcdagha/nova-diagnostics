"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { X } from "lucide-react";
import { siteConfig } from "@/config/site";

const groups = [
  { heading: "Testing and visits", paths: [
    ["Find a test", "/tests/"], ["Health packages", "/packages/"],
    ["Home collection", "/home-sample-collection/"], ["Upload prescription", "/upload-prescription/"],
    ["Visit us", "/pathology-lab-in-vashi/"], ["Book a test", "/book/"],
  ] },
  { heading: "Reports and support", paths: [
    ["My reports", "/reports/"], ["Sign in for past reports", "/patient/login/"],
    ["About Nova", "/about/"], ["Contact the lab", "/contact/"],
    ["Doctor enquiries", "/contact/#doctors"],
  ] },
];

export function SiteMenu() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [standard, setStandard] = useState(true);
  useEffect(() => {
    function readPreference() {
      try { setStandard(localStorage.getItem("nova.standardCursor") === "1"); } catch { /* use browser defaults */ }
    }
    readPreference();
    window.addEventListener("storage", readPreference);
    return () => window.removeEventListener("storage", readPreference);
  }, []);
  function toggleCursor() {
    try {
      if (standard) localStorage.removeItem("nova.standardCursor");
      else localStorage.setItem("nova.standardCursor", "1");
    } catch { /* The preference can still be applied for this visit. */ }
    setStandard(!standard);
  }
  const path = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => { dialog.current?.close(); }, [path]);
  return (
    <>
      <nav className="nova-nav" data-cursor={standard ? "standard" : "syringe"} aria-label="Main navigation">
        <Link href="/tests/">Find a test</Link>
        <Link href="/reports/">My reports</Link>
        <button type="button" aria-controls="nova-menu" aria-haspopup="dialog" aria-expanded={open}
          onClick={() => { dialog.current?.showModal(); setOpen(true); }}>Menu <i aria-hidden="true" /></button>
      </nav>
      <dialog ref={dialog} className="nova-menu" id="nova-menu" aria-label="Menu"
        onClose={() => setOpen(false)}
        onClick={e => {
          if (e.target === e.currentTarget || (e.target instanceof Element && e.target.closest("a"))) dialog.current?.close();
        }}>
        <div>
          <div className="nova-menu-top">
            <strong>Menu</strong>
            <button type="button" onClick={() => dialog.current?.close()}>Close <X size={18} aria-hidden /></button>
          </div>
          <div className="nova-columns">
            {groups.map(({ heading, paths }) => (
              <nav aria-label={heading} key={heading}>
                <p>{heading}</p>
                {paths.map(([label, href]) =>
                  <Link href={href} key={label} aria-current={path.replace(/\/$/, "") + "/" === href ? "page" : undefined}>{label}</Link>
                )}
              </nav>
            ))}
          </div>
          <div className="nova-legal">
            <a href={siteConfig.url}>Home</a><Link href="/blog/">Health guides</Link>
            <Link href="/privacy-policy/">Privacy</Link><Link href="/terms/">Terms</Link>
            <Link href="/terms/#refunds-and-cancellations">Cancellations and refunds</Link>
          </div>
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <a href={`tel:${siteConfig.phone}`} className="nova-action">Call Nova</a>
            <button className="nova-cursor" type="button" role="switch" aria-checked={standard} onClick={toggleCursor}>
              Use standard cursor <i aria-hidden />
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
}
