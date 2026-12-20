import type { Metadata } from "next";
import Image from "next/image";
import { ArrowRight, MapPin } from "lucide-react";
import { Button } from "@/components/ds";
import { Breadcrumbs } from "@/components/ui/Breadcrumbs";
import { siteConfig } from "@/config/site";

export const metadata: Metadata = {
  title: "About Nova Diagnostics",
  description: "Meet the team behind Nova Diagnostics, a pathology lab in Sector 14, Vashi, Navi Mumbai.",
  alternates: { canonical: "/about" },
};

export default function AboutPage() {
  return (
    <div className="nova-info nova-about">
      <Breadcrumbs items={[{ label: "About" }]} />
      <section className="nova-intro">
        <div>
          <h1>About Nova Diagnostics</h1>
          <p>
            Our pathology lab in Sector 14, Vashi has served families in Navi Mumbai for over three decades.
            Visit us for blood tests and preventive checkups, or arrange sample collection at home.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Button href="/tests/" trailingIcon={<ArrowRight />}>Find a test</Button>
            <Button href="/pathology-lab-in-vashi/" variant="secondary" icon={<MapPin />}>Visit us</Button>
          </div>
        </div>
        <div className="nova-reception">
          <Image src="/images/nova-lab-hero.webp" alt="Reception at Nova Diagnostics in Vashi"
            fill sizes="(min-width: 780px) 40vw, 100vw" className="object-cover" preload unoptimized />
        </div>
      </section>
      <section id="medical-leadership">
        <h2>Lab leadership</h2>
        <ul>
          {siteConfig.doctors.map(doctor => (
            <li key={doctor.name}>
              {doctor.imageAvailable && <Image src={doctor.image} alt="" width={80} height={80} unoptimized />}
              <div>
                <h3>{doctor.name}</h3>
                <p>{doctor.role}</p>
                <p>{doctor.degree}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
