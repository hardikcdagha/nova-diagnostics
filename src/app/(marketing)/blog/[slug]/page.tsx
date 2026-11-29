import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BlogCard } from "@/components/BlogCard";
import { Container, Section } from "@/components/ds";
import { PageHeader } from "@/components/marketing/PageHeader";
import { CTASection } from "@/components/ui/CTASection";
import { DisclaimerBox } from "@/components/ui/DisclaimerBox";
import { blogPosts, getBlogPostBySlug, postReadingTime } from "@/data/blog";
import { formatPublishDate } from "@/lib/utils";

type PageProps = {
  params: Promise<{ slug: string }>;
};

export function generateStaticParams() {
  return blogPosts.map((post) => ({ slug: post.slug }));
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const post = getBlogPostBySlug(slug);

  if (!post) {
    return {
      title: "Health Guide Not Found",
    };
  }

  return {
    title: post.title,
    description: post.excerpt,
    alternates: {
      canonical: `/blog/${post.slug}`,
    },
  };
}

export default async function BlogPostPage({ params }: PageProps) {
  const { slug } = await params;
  const post = getBlogPostBySlug(slug);

  if (!post) {
    notFound();
  }

  const others = blogPosts.filter((p) => p.slug !== post.slug).slice(0, 2);

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: "Health guides", href: "/blog" }, { label: post.title }]}
        eyebrow="Health guide"
        title={post.title}
        description={post.excerpt}
      >
        <p className="mt-6 text-sm text-fg-subtle">
          <time dateTime={post.date}>{formatPublishDate(post.date)}</time>
          <span aria-hidden="true"> · </span>
          {postReadingTime(post)}
          <span aria-hidden="true"> · </span>
          Nova Diagnostics
        </p>
      </PageHeader>

      <Section tone="surface">
        <Container size="narrow">
          <article className="flex flex-col gap-10">
            {post.sections.map((section) => (
              <section key={section.heading}>
                <h2 className="font-display text-display-md font-medium text-fg">{section.heading}</h2>
                <p className="mt-4 text-lg leading-8 text-fg-muted">{section.body}</p>
              </section>
            ))}
            <DisclaimerBox />
          </article>
        </Container>
      </Section>

      {others.length ? (
        <Section className="border-t border-line" spacing="md">
          <Container>
            <h2 className="font-display text-display-md font-medium text-fg">More guides</h2>
            <div className="mt-8 grid gap-6 md:grid-cols-2">
              {others.map((p) => (
                <BlogCard key={p.slug} post={p} />
              ))}
            </div>
          </Container>
        </Section>
      ) : null}

      <CTASection />
    </>
  );
}
