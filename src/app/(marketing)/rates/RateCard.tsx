"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import snapshot from "@/data/rates-2026-12-27.json";
import { rateNames } from "@/data/rateNames";
import { packages } from "@/data/packages";
import { rights } from "@/data/rights";
import { siteConfig } from "@/config/site";
import { inr } from "@/lib/booking";
import { isChristmas, subscribe } from "@/lib/christmas.mjs";
import { useBookingCatalogue } from "@/components/booking/Catalogue";

const langs = ["en", "mr", "hi"];
function Trio({ words }: { words: string[] }) {
  return <>{words.map((s,i) => <span key={i} lang={langs[i]}>{s}</span>)}</>;
}
const extras = new Set(["G6PD", "CPKMB", "RF", "TROPI"]);
const fallback = snapshot.filter(r => extras.has(r.code));
const noClock = () => null;

export function RateCard() {
  const [query,setQuery] = useState("");
  const { prices, ready, error, refresh } = useBookingCatalogue();
  const [counter,setCounter] = useState<typeof snapshot | null>(null);
  const christmas = useSyncExternalStore(subscribe, isChristmas, noClock);
  useEffect(() => {
    if (!ready) return;
    const controller = new AbortController();
    fetch(process.env.NEXT_PUBLIC_SUPABASE_URL + "/functions/v1/nova-rates", {
      signal: controller.signal, cache:"no-store", credentials:"omit",
    }).then(async response => {
      if (!response.ok) throw Error();
      const rows = await response.json();
      if (Array.isArray(rows) && rows.every(r => extras.has(r.code) && typeof r.name === "string" && Number(r.price_inr)>0)) setCounter(rows);
    }).catch(() => { if (!controller.signal.aborted) setCounter(null); });
    return () => controller.abort();
  }, [ready, prices]);
  const live = Array.from(prices.values()).filter(r => !r.code.startsWith("PKG_"));
  const tests = ready ? [...live, ...(counter ?? fallback).filter(r => !live.some(b => b.code === r.code))].sort((a,b) => a.name.localeCompare(b.name)) : snapshot;
  const rows = [
    ...packages.map(p => ({ key:p.slug, name:p.name, href:"/packages/"+p.slug+"/", price:christmas === null ? null : christmas ? p.christmasPrice : p.packagePrice, pkg:p })),
    ...tests.map(t => ({ key:t.code, name:t.name, href:live.some(r=>r.code===t.code) ? "/tests/?q="+encodeURIComponent(t.code) : "", price:Number(t.price_inr), pkg:null })),
  ];
  const shown = rows.filter(r => [r.key,r.name,...(rateNames[r.key] ?? [])].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  return <article className="rate-card">
    <p>Nova Diagnostics · Vashi · {siteConfig.displayPhone}</p>
    <h1>Rates <span lang="mr">दरपत्रक</span> <span lang="hi">शुल्क सूची</span></h1>
    <nav>
      <a href={"https://wa.me/"+siteConfig.whatsappNumber+"?text=Book"}>Book on WhatsApp</a>
      <Link href="/book/">Book online</Link><a href="#rights">Patient rights</a>
      <button onClick={() => window.print()}>Print all</button>
      <button onClick={refresh}>Refresh</button>
    </nav>
    <label>Find a service · शोधा · खोजें
      <input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="CBC, थायरॉइड, मधुमेह…" />
    </label>
    <div className="rate-note"><Trio words={[
      "Home collection in covered areas is free. Individual tests booked online at the lab get 5% off from ₹500, up to ₹100. Pay staff at your visit.",
      "सेवा क्षेत्रात घरी नमुना संकलन मोफत. प्रयोगशाळेत स्वतंत्र चाचण्या ऑनलाइन बुक केल्यास ₹५०० पासून ५% सूट, कमाल ₹१००. भेटीवेळी पैसे द्या.",
      "सेवा क्षेत्र में घर से नमूना लेना निःशुल्क है। लैब में अलग-अलग जाँचों की ऑनलाइन बुकिंग पर ₹५०० से ५% छूट, अधिकतम ₹१००। भुगतान मुलाकात के समय करें।",
    ]}/></div>
    {christmas !== false && <p>Package offer through 3 Jan 2027 IST · <span lang="mr">पॅकेज सवलत ३ जानेवारीपर्यंत</span> · <span lang="hi">पैकेज छूट ३ जनवरी तक</span></p>}
    {(!ready || !counter) && <p role="status">{error ? "Live prices unavailable. " : ""}{ready ? "† " : ""}27 Dec 2026 · Confirm dated rates with Nova · दर तपासा · शुल्क की पुष्टि करें</p>}
    <p className="rate-count" aria-live="polite">{shown.length} services</p>
    <table><thead><tr><th>Service · सेवा</th><th>Rate · दर · शुल्क</th></tr></thead>
      <tbody>{rows.map(r => <tr key={r.key} className={shown.includes(r) ? "" : "rate-hidden"}>
        <th scope="row">
          {r.href ? <Link href={r.href}>{r.name}</Link> : r.name}
          {!r.pkg && <small> {r.key}{ready && !counter && !r.href ? " †" : ""}</small>}
          {rateNames[r.key] && <><span lang="mr">{rateNames[r.key][0]}</span><span lang="hi">{rateNames[r.key][1]}</span></>}
        </th>
        <td>{r.price !== null ? inr(r.price) : r.pkg && <>{inr(r.pkg.christmasPrice)}<small>4 Jan 2027 → {inr(r.pkg.packagePrice)}</small></>}
          {!r.pkg && r.href && <a className="rate-book" href={"https://wa.me/"+siteConfig.whatsappNumber+"?text="+encodeURIComponent("BOOK "+r.key)} aria-label={"Book "+r.name+" on WhatsApp"}>WhatsApp</a>}
        </td>
      </tr>)}</tbody>
    </table>
    {!shown.length && <button onClick={()=>setQuery("")}>Show all rates</button>}
    <section id="rights">
      <p>Nova Diagnostics · Vashi · {siteConfig.displayPhone}</p>
      <h2>Patient rights · रुग्णांचे हक्क · मरीज़ों के अधिकार</h2>
      <ol>{rights.map(words=><li key={words[0]}><Trio words={words}/></li>)}</ol>
      <div className="rate-note"><Trio words={[
        "Ask for a written estimate before additional charges. Except in emergencies, these require your consent. Contact the lab for billing questions or complaints.",
        "अतिरिक्त शुल्कासाठी लेखी अंदाज मागा. आपत्कालीन परिस्थिती वगळता तुमची संमती आवश्यक आहे. बिल किंवा तक्रारीसाठी प्रयोगशाळेशी संपर्क साधा.",
        "अतिरिक्त शुल्क से पहले लिखित अनुमान माँगें। आपात स्थिति को छोड़कर आपकी सहमति ज़रूरी है। बिल या शिकायत के लिए लैब से संपर्क करें।",
      ]}/></div>
    </section>
  </article>;
}
