import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { AdminNav } from '@/components/admin/admin-nav'
import { ProductionNewsEditor } from '@/components/admin/production-news-editor'
import { Badge } from '@/components/ui/badge'
import { Container, PageHero } from '@/components/site-sections'
import { recordAudit } from '@/lib/audit'
import { requireStaffPage } from '@/lib/authz'
import { cms } from '@/lib/cms'

export const metadata: Metadata = { title: 'Production Blog Editor' }
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

type PageProps = { searchParams: Promise<{ slug?: string | string[] }> }

export default async function ProductionNewsEditorPage({ searchParams }: PageProps) {
  const submissionEnabled = process.env.VERCEL_ENV === 'production'
  const staff = await requireStaffPage('news:manage')
  const query = await searchParams
  const slug = Array.isArray(query.slug) ? query.slug[0] : query.slug
  const [entries, selected] = await Promise.all([
    cms.getEntries('news'),
    slug ? cms.getEntry('news', slug) : Promise.resolve(null),
  ])
  if (slug && !selected) notFound()

  await recordAudit(staff, {
    action: 'news.production_editor.view',
    targetType: 'news_entry',
    targetId: selected?.slug,
    metadata: { mode: selected ? 'edit' : 'create', entries: entries.length },
  })

  return <>
    <PageHero
      eyebrow="Production publishing"
      title={selected ? 'Edit a News & Updates post.' : 'Create a News & Updates post.'}
      description={submissionEnabled ? 'Submit verified changes as a GitHub pull request. The public site updates only after the pull request is merged.' : 'Preview the production publishing form. Submissions are disabled here; GitHub pull requests can be created only on the live site.'}
    />
    <section className="bg-secondary py-12 sm:py-16">
      <Container>
        <AdminNav staff={staff} current="/admin/news" />
        <div className="flex flex-col gap-8 lg:flex-row">
          <aside aria-labelledby="news-entry-list-title" className="flex flex-col gap-4 lg:w-80 lg:shrink-0">
            <div className="flex items-center justify-between gap-3">
              <h2 id="news-entry-list-title" className="font-display text-xl text-foreground">Existing entries</h2>
              <Link href="/admin/news/editor" className="text-sm font-semibold text-primary underline-offset-4 hover:underline">New post</Link>
            </div>
            {entries.length ? (
              <ul className="flex flex-col gap-2">
                {entries.map((entry) => (
                  <li key={entry.slug}>
                    <Link
                      href={`/admin/news/editor?slug=${encodeURIComponent(entry.slug)}`}
                      aria-current={entry.slug === selected?.slug ? 'page' : undefined}
                      className="flex min-h-14 items-center justify-between gap-3 rounded-sm border border-border bg-card px-4 py-3 text-sm hover:border-primary aria-[current=page]:border-primary"
                    >
                      <span className="min-w-0 truncate font-semibold text-foreground">{entry.title}</span>
                      <Badge variant={entry.data.status === 'published' ? 'secondary' : 'outline'}>{entry.data.status}</Badge>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="rounded-sm border border-border bg-card p-4 text-sm leading-relaxed text-muted-foreground">No posts yet. Use the form to create the first News & Updates entry.</p>
            )}
          </aside>
          <div className="min-w-0 flex-1">
            <ProductionNewsEditor
              mode={selected ? 'update' : 'create'}
              initial={selected ? { slug: selected.slug, content: selected.data, body: selected.body } : null}
              submissionEnabled={submissionEnabled}
            />
          </div>
        </div>
      </Container>
    </section>
  </>
}
