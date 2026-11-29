"use client";

import Image from "next/image";
import { useState } from "react";
import { Phone } from "lucide-react";
import type { DoctorProfile } from "@/config/site";
import { getDoctorCallUrl } from "@/lib/utils";

export function DoctorCard({ doctor }: { doctor: DoctorProfile }) {
  const [imageFailed, setImageFailed] = useState(false);
  const initials = doctor.name
    .replace(/^Dr\.\s*/i, "")
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2);
  const showImage = doctor.imageAvailable !== false && !imageFailed;

  // The registration number lives in the bio; show it once, as its own line.
  const regMatch = doctor.bio.match(/Reg\s*No[:\s]+([^\s]+?)\.?(\s|$)/i);
  const regNo = regMatch ? regMatch[1] : null;
  const bio = doctor.bio.replace(/\s*Reg\s*No[:\s]+[^\s]+/i, "").trim();

  return (
    <article className="grid overflow-hidden rounded-lg border border-line bg-surface shadow-xs sm:grid-cols-[13rem_1fr]">
      <div className="relative aspect-[4/3] bg-ink-950 sm:aspect-auto sm:min-h-full">
        {showImage ? (
          <Image
            src={doctor.image}
            alt={`Portrait of ${doctor.name}`}
            fill
            sizes="(min-width: 640px) 208px, 100vw"
            className="object-cover object-top"
            onError={() => setImageFailed(true)}
            unoptimized
          />
        ) : (
          <span className="grid size-full min-h-56 place-items-center font-display text-4xl text-fg-inverse">{initials}</span>
        )}
      </div>
      <div className="flex flex-col p-6 sm:p-7">
        <p className="text-xs font-semibold uppercase tracking-[0.12em] text-accent">{doctor.role}</p>
        <h3 className="mt-2 font-display text-display-md font-medium text-fg">{doctor.name}</h3>
        {doctor.degree && !doctor.degree.startsWith("[") ? (
          <p className="mt-1 text-sm font-medium text-fg-muted">{doctor.degree}</p>
        ) : null}
        {regNo ? <p className="mt-1 text-xs text-fg-subtle">Registration no. {regNo}</p> : null}
        <p className="mt-4 flex-1 text-[0.9375rem] leading-7 text-fg-muted">{bio}</p>
        <a
          href={getDoctorCallUrl(doctor.phone)}
          className="mt-5 inline-flex items-center gap-2 text-sm font-medium text-fg-muted hover:text-accent"
        >
          <Phone className="size-4" aria-hidden="true" />
          {doctor.displayPhone}
        </a>
      </div>
    </article>
  );
}
