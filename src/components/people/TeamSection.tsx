import { ClipboardCheck, Headphones, Home, Microscope } from "lucide-react";
import { Container, Section, SectionHeader } from "@/components/ds";
import { teamMembers } from "@/data/team";

const roleIcons = {
  "Lab Team": Microscope,
  "Sample Collection Team": Home,
  "Patient Support": Headphones,
  "Reporting and Coordination": ClipboardCheck,
};

export function TeamSection() {
  const visibleMembers = teamMembers.filter((member) => member.showOnWebsite);
  if (!visibleMembers.length) return null;

  return (
    <Section>
      <Container>
        <SectionHeader
          eyebrow="The team"
          title="Behind every report"
          description="From the collector at your door to the person who sends your report, each step has an owner."
        />
        <ul className="mt-12 grid gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
          {visibleMembers.map((member) => {
            const Icon = roleIcons[member.role as keyof typeof roleIcons] ?? Microscope;
            return (
              <li key={member.role} className="bg-surface p-6">
                <span className="grid size-11 place-items-center rounded-md bg-teal-50 text-accent">
                  <Icon className="size-5" aria-hidden="true" />
                </span>
                <h3 className="mt-5 font-semibold text-fg">{member.role}</h3>
                <p className="mt-2 text-[0.9375rem] leading-7 text-fg-muted">{member.shortBio}</p>
              </li>
            );
          })}
        </ul>
      </Container>
    </Section>
  );
}
