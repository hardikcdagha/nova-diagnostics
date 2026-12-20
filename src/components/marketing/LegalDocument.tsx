import { Container, Section } from "@/components/ds";
import { PageHeader } from "@/components/marketing/PageHeader";
import { DisclaimerBox } from "@/components/ui/DisclaimerBox";

function slug(text: string) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
}

/** Readable layout for policy pages: header, contents list and numbered sections. */
export function LegalDocument({
  crumb,
  eyebrow,
  title,
  description,
  sections,
  footnote,
}: {
  crumb: string;
  eyebrow: string;
  title: string;
  description: string;
  sections: Array<{ title: string; body: string }>;
  footnote?: string;
}) {
  return (
    <>
      <PageHeader breadcrumbs={[{ label: crumb }]} eyebrow={eyebrow} title={title} description={description} />
      <Section tone="surface">
        <Container className="grid gap-12 lg:grid-cols-[16rem_1fr] lg:gap-16">
          <nav aria-label="On this page" className="hidden lg:block">
            <div className="sticky top-24">
              <p className="text-xs font-semibold uppercase tracking-[0.12em] text-fg-subtle">On this page</p>
              <ol className="mt-4 flex flex-col gap-1 border-l border-line">
                {sections.map((s) => (
                  <li key={s.title}>
                    <a href={`#${slug(s.title)}`} className="-ml-px flex min-h-8 items-center border-l border-transparent pl-4 text-sm text-fg-muted hover:border-fg hover:text-fg">
                      {s.title}
                    </a>
                  </li>
                ))}
              </ol>
            </div>
          </nav>
          <div className="max-w-3xl">
            <ol className="flex flex-col gap-10">
              {sections.map((s, i) => (
                <li key={s.title} id={slug(s.title)} className="scroll-mt-24">
                  <h2 className="flex gap-3 text-xl font-semibold text-fg">
                    <span className="tabular text-fg-subtle">{i + 1}.</span>
                    {s.title}
                  </h2>
                  <p className="mt-3 text-[0.9375rem] leading-7 text-fg-muted">{s.body}</p>
                </li>
              ))}
            </ol>
            {footnote ? (
              <div className="mt-12">
                <DisclaimerBox>{footnote}</DisclaimerBox>
              </div>
            ) : null}
          </div>
        </Container>
      </Section>
    </>
  );
}
