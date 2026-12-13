import Image from 'next/image'
import Link from 'next/link'
import { ArrowUpRight, Newspaper } from 'lucide-react'
import { Container, PageHero } from '@/components/site-sections'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { pageMetadata } from '@/lib/seo'
import { cms } from '@/lib/cms'
import { formatDate } from 'v0-cms/react'

export const metadata = pageMetadata('News & Updates', 'Follow the development of Shepherds Not Sheep and find factual organizational updates as they are published.', '/news')

export default async function NewsPage() {
  const allEntries = await cms.getEntries('news')
  const posts = allEntries.filter((post) => post.data.status === 'published')
  const featured = posts.find((post) => post.data.featured)
  const articles = posts.filter((post) => post.slug !== featured?.slug)

  return <>
    <PageHero eyebrow="News & Updates" title="Progress worth sharing." description="Verified organizational updates, program milestones, and community news as the mission develops." />
    <section className="bg-secondary py-12 sm:py-16">
      <Container>
        {featured ? <article className="mb-12 grid overflow-hidden border border-border bg-card md:grid-cols-[1.05fr_0.95fr]">
          <div className="flex flex-col items-start justify-center p-6 sm:p-10">
            <span className="eyebrow text-primary">Featured · {featured.data.category}</span>
            {featured.data.date && <time dateTime={featured.data.date} className="mt-4 text-sm text-muted-foreground">{formatDate(featured.data.date)}</time>}
            <h2 className="mt-3 font-display text-3xl leading-tight text-foreground sm:text-4xl">{featured.title}</h2>
            {featured.data.description && <p className="mt-4 max-w-xl leading-7 text-muted-foreground">{featured.data.description}</p>}
            <Link href={`/news/${featured.slug}`} className="mt-6 inline-flex min-h-11 items-center gap-2 bg-primary px-5 text-sm font-semibold text-primary-foreground hover:bg-primary/90">Read the update <ArrowUpRight aria-hidden="true" className="size-4" /></Link>
          </div>
          {featured.data.image ? <div className="relative min-h-64 bg-muted md:min-h-full"><Image src={featured.data.image} alt={featured.data.imageAlt || featured.title} fill unoptimized sizes="(min-width: 768px) 45vw, 100vw" className="object-cover" /></div> : <div className="hidden items-center justify-center border-l border-border bg-background md:flex"><Newspaper aria-hidden="true" className="size-16 text-primary/35" /></div>}
        </article> : null}

        {articles.length ? <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {articles.map((post) => <article key={post.slug} className="flex h-full flex-col border border-border bg-card">
            {post.data.image ? <div className="relative aspect-[16/9] bg-muted"><Image src={post.data.image} alt={post.data.imageAlt || post.title} fill unoptimized sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw" className="object-cover" /></div> : null}
            <div className="flex flex-1 flex-col items-start p-6">
              <span className="eyebrow text-primary">{post.data.category}</span>
              {post.data.date && <time dateTime={post.data.date} className="mt-3 text-sm text-muted-foreground">{formatDate(post.data.date)}</time>}
              <h2 className="mt-3 font-display text-2xl leading-tight text-foreground"><Link href={`/news/${post.slug}`} className="underline-offset-4 hover:underline">{post.title}</Link></h2>
              {post.data.description && <p className="mt-3 line-clamp-3 leading-7 text-muted-foreground">{post.data.description}</p>}
              <Link href={`/news/${post.slug}`} className="mt-auto inline-flex min-h-11 items-center gap-2 pt-5 text-sm font-semibold text-primary underline-offset-4 hover:underline">Read update <ArrowUpRight aria-hidden="true" className="size-4" /></Link>
            </div>
          </article>)}
        </div> : null}

        {!posts.length ? <Empty className="border border-border bg-card py-16">
          <EmptyHeader>
            <EmptyMedia variant="icon"><Newspaper aria-hidden="true" /></EmptyMedia>
            <EmptyTitle>No articles published yet</EmptyTitle>
            <EmptyDescription>We will publish updates when there is confirmed news to share. In the meantime, our transparency page explains our current status and what we are building.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent><Link href="/transparency" className="inline-flex min-h-11 items-center justify-center bg-primary px-5 text-sm font-semibold text-primary-foreground">See where we stand</Link><Link href="/get-involved" className="inline-flex min-h-11 items-center justify-center border border-border px-5 text-sm font-semibold text-foreground">Get involved</Link></EmptyContent>
        </Empty> : null}
      </Container>
    </section>
  </>
}
