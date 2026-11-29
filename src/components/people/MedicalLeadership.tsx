import { DoctorCard } from "@/components/people/DoctorCard";
import { Container, Section, SectionHeader } from "@/components/ds";
import { siteConfig } from "@/config/site";

export function MedicalLeadership() {
  return (
    <Section id="medical-leadership" tone="surface" className="scroll-mt-20 border-y border-line">
      <Container>
        <SectionHeader
          eyebrow="Leadership"
          title="The people who run the lab"
          description="An experienced laboratory lead and a consultant pathologist oversee the work at Nova Diagnostics."
        />
        <div className="mt-12 grid gap-6 xl:grid-cols-2">
          {siteConfig.doctors.map((doctor) => (
            <DoctorCard key={doctor.name} doctor={doctor} />
          ))}
        </div>
      </Container>
    </Section>
  );
}
