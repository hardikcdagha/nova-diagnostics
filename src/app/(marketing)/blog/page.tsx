import type { Metadata } from "next";
import { BlogCard } from "@/components/BlogCard";
import { Container, Section } from "@/components/ds";
import { PageHeader } from "@/components/marketing/PageHeader";
import { blogPosts } from "@/data/blog";

export const metadata: Metadata = {
  title: "Health Guides",
  description:
    "Read patient-friendly health guides from Nova Diagnostics about blood test preparation, fasting tests, full body checkups and home blood tests in Vashi.",
  alternates: {
    canonical: "/blog",
  },
};

export default function BlogPage() {
  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: "Health guides" }]}
        eyebrow="Health guides"
        title="Plain-language guides for patients"
        description="Short articles on preparing for tests and understanding common checkups. For general awareness only; they don't replace advice from your doctor."
      />
      <Section>
        <h2 className="sr-only">All health guides</h2>
        <Container className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {blogPosts.map((post) => (
            <BlogCard key={post.slug} post={post} />
          ))}
        </Container>
      </Section>
    </>
  );
}
