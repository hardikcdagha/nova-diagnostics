"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { useVisit } from "@/components/VisitSelection";
import { CartButton, CartFeedback } from "@/components/booking/Cart";
import { X, Search, UserRound } from "lucide-react";
import { siteConfig } from "@/config/site";

const groups = [
  { heading: "Testing and visits", paths: [
    ["Find a test", "/tests/"], ["Health packages", "/packages/"],
    ["Home collection", "/home-sample-collection/"], ["Upload prescription", "/upload-prescription/"],
    ["Visit us", "/pathology-lab-in-vashi/"], ["Book a test", "/book/"],
  ] },
  { heading: "Reports and support", paths: [
    ["Find a report", "/reports/"], ["Sign in for past reports", "/patient/login/"],
    ["About Nova", "/about/"], ["Contact the lab", "/contact/"],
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
  const {owner}=useVisit();
  const account=owner?"/patient/account/":"/patient/login/";
  const label=owner?"My account":"Sign in";
  const sections=groups.map(g=>g.heading==="Reports and support"&&owner?{...g,paths:[
    ["My bookings","/patient/bookings/"],["My reports","/patient/dashboard/"],["My account",account],
    ["Find a report with a number","/reports/"],...g.paths.slice(2),
  ]}:g);
  const [open, setOpen] = useState(false);
  useEffect(() => { dialog.current?.close(); }, [path]);
  return (
    <>
      <nav className="nova-nav" data-cursor={standard ? "standard" : "syringe"} aria-label="Main navigation">
        <Link className="nav-search" href="/tests/" aria-label="Find a test"><Search size={20} aria-hidden/><span>Find a test</span></Link>
        <Link className="nav-wide" href="/packages/">Packages</Link>
        {owner&&<Link className="nav-wide" href="/patient/bookings/">My bookings</Link>}
        <Link className="nav-wide" href={owner?"/patient/dashboard/":"/reports/"}>My reports</Link>
        <Link className="nav-account" href={account} aria-label={label}><UserRound size={19} aria-hidden/><span>{label}</span></Link>
        <CartButton/>
        <button type="button" aria-controls="nova-menu" aria-haspopup="dialog" aria-expanded={open}
          onClick={() => { dialog.current?.showModal(); setOpen(true); }}>Menu <i aria-hidden="true" /></button>
      </nav>
      <CartFeedback/>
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
            {sections.map(({ heading, paths }) => (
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
            <Link href="/privacy-policy/">Privacy</Link><Link href="/terms/">Terms and refunds</Link>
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
