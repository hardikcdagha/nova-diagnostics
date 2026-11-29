import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { postReadingTime, type BlogPost } from "@/data/blog";
import { formatPublishDate } from "@/lib/utils";

export function BlogCard({ post }: { post: BlogPost }) {
  return (
    <article className="group relative flex h-full flex-col rounded-lg border border-line bg-surface p-6 shadow-xs transition-[border-color,box-shadow] hover:border-line-strong hover:shadow-md">
      <p className="text-sm text-fg-subtle">
        <time dateTime={post.date}>{formatPublishDate(post.date)}</time>
        <span aria-hidden="true"> · </span>
        {postReadingTime(post)}
      </p>
      <h3 className="mt-3 font-display text-2xl font-medium leading-snug text-fg">
        <Link href={`/blog/${post.slug}`} className="after:absolute after:inset-0 after:rounded-lg focus-visible:outline-none">
          {post.title}
        </Link>
      </h3>
      <p className="mt-3 flex-1 text-[0.9375rem] leading-7 text-fg-muted">{post.excerpt}</p>
      <span className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold text-accent">
        Read the guide
        <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
      </span>
    </article>
  );
}
