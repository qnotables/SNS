import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { ArrowLeft, ArrowUpRight } from 'lucide-react'
import { notFound } from 'next/navigation'
import { Container } from '@/components/site-sections'
import { SafePostBody } from '@/components/news/safe-post-body'
import { cms } from '@/lib/cms'
import { pageMetadata, siteUrl } from '@/lib/seo'
import { formatDate } from 'v0-cms/react'

export async function generateStaticParams() {
  const posts = await cms.getEntries('news')
  return posts.filter((post) => post.data.status === 'published').map((post) => ({ slug: post.slug }))
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params
  const post = await cms.getEntry('news', slug)
  if (!post || post.data.status !== 'published') return { title: 'Update not found', robots: { index: false, follow: false } }

  const description = post.data.description || `Read the latest update from Shepherds Not Sheep: ${post.title}.`
  const metadata = pageMetadata(post.title, description, `/news/${post.slug}`)
  return {
    ...metadata,
    openGraph: { ...metadata.openGraph, type: 'article', publishedTime: post.data.date ? `${post.data.date}T12:00:00Z` : undefined, authors: [post.data.author] },
  }
}

export default async function NewsArticlePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const post = await cms.getEntry('news', slug)
  if (!post || post.data.status !== 'published') notFound()

  const articleUrl = `${siteUrl}/news/${post.slug}`
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: post.title,
    description: post.data.description,
    datePublished: post.data.date,
    author: { '@type': 'Organization', name: post.data.author },
    publisher: { '@type': 'Organization', name: 'Shepherds Not Sheep', url: siteUrl },
    mainEntityOfPage: articleUrl,
    image: post.data.image ? new URL(post.data.image, siteUrl).toString() : undefined,
  }

  return <>
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />
    <section className="bg-background py-12 sm:py-16">
      <Container className="max-w-4xl">
        <Link href="/news" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-primary underline-offset-4 hover:underline"><ArrowLeft aria-hidden="true" className="size-4" />All news</Link>
        <article className="mt-8">
          <header className="max-w-3xl">
            <p className="eyebrow text-primary">{post.data.category}</p>
            <h1 className="mt-4 font-display text-4xl leading-tight text-foreground text-balance sm:text-5xl">{post.title}</h1>
            {post.data.description && <p className="mt-5 text-lg leading-8 text-muted-foreground">{post.data.description}</p>}
            <div className="mt-6 flex flex-wrap items-center gap-x-3 gap-y-1 border-y border-border py-4 text-sm text-muted-foreground">
              <span>{post.data.author}</span>
              {post.data.date && <><span aria-hidden="true">·</span><time dateTime={post.data.date}>{formatDate(post.data.date)}</time></>}
            </div>
          </header>
          {post.data.image ? <figure className="relative mt-8 aspect-[16/9] overflow-hidden bg-muted"><Image src={post.data.image} alt={post.data.imageAlt || post.title} fill unoptimized sizes="(min-width: 1024px) 896px, 100vw" className="object-cover" /></figure> : null}
          <SafePostBody markdown={post.body} />
          {post.data.relatedLinks.length ? <aside className="mt-12 border-t border-border pt-8"><h2 className="font-display text-2xl text-foreground">Related resources</h2><ul className="mt-4 flex flex-col gap-3">{post.data.relatedLinks.map((item) => <li key={`${item.label}-${item.url}`}><a href={item.url} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-2 font-semibold text-primary underline-offset-4 hover:underline">{item.label}<ArrowUpRight aria-hidden="true" className="size-4" /></a></li>)}</ul></aside> : null}
        </article>
      </Container>
    </section>
  </>
}
