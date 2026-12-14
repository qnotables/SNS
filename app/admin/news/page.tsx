import type { Metadata } from 'next'
import Link from 'next/link'
import { ArrowUpRight, Info } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { CmsEditorLink } from '@/components/admin/cms-editor-link'
import { AdminNav } from '@/components/admin/admin-nav'
import { Container, PageHero } from '@/components/site-sections'
import { recordAudit } from '@/lib/audit'
import { requireStaffPage } from '@/lib/authz'
import { cms } from '@/lib/cms'
import { formatDate } from 'v0-cms/react'

export const metadata: Metadata = { title: 'News editor' }

export default async function AdminNewsPage() {
  const staff = await requireStaffPage('news:manage')
  const entries = await cms.getEntries('news')
  const published = entries.filter((entry) => entry.data.status === 'published')
  const drafts = entries.filter((entry) => entry.data.status === 'draft')
  await recordAudit(staff, { action: 'news.editor.view', targetType: 'news_entry', metadata: { published: published.length, drafts: drafts.length } })

  return <>
    <PageHero eyebrow="Private publishing" title="News editor." description="Write and review draft updates, then publish verified organizational news to the public News & Updates page." />
    <section className="bg-secondary py-12 sm:py-16">
      <Container>
        <AdminNav staff={staff} current="/admin/news" />
        <section aria-labelledby="publishing-workspace-title" className="mb-6 flex flex-col gap-5 border border-border bg-card p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div className="flex flex-col gap-3">
            <div>
              <p className="eyebrow text-primary">Publishing workspace</p>
              <h2 id="publishing-workspace-title" className="mt-2 font-display text-2xl text-foreground">News & Updates</h2>
            </div>
            <div className="flex flex-wrap gap-2" aria-label="Post totals">
              <Badge variant="outline">{drafts.length} {drafts.length === 1 ? 'draft' : 'drafts'}</Badge>
              <Badge variant="secondary">{published.length} published</Badge>
            </div>
          </div>
          <CmsEditorLink staff={staff} />
          {process.env.VERCEL_ENV !== 'production' ? <Link href="/admin/news/editor" className="text-sm font-semibold text-primary underline-offset-4 hover:underline">Preview the in-app editor</Link> : null}
        </section>
        <Alert role="note" className="mb-8 border-border bg-secondary">
          <Info aria-hidden="true" />
          <AlertTitle>Keep updates verified and public-safe</AlertTitle>
          <AlertDescription>Check dates, image descriptions, links, and factual claims before publishing. Do not include private veteran, donor, or staff information.</AlertDescription>
        </Alert>
        <div className="mt-8 flex flex-wrap items-center justify-between gap-4">
          <h2 className="font-display text-2xl text-foreground">All entries</h2>
          <Link href="/news" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-primary underline-offset-4 hover:underline">View public News & Updates <ArrowUpRight aria-hidden="true" className="size-4" /></Link>
        </div>
        <div className="mt-4 overflow-x-auto border border-border bg-card">
          <table className="w-full min-w-[640px] text-left text-sm">
            <caption className="sr-only">News article drafts and published entries</caption>
            <thead className="border-b border-border bg-primary text-primary-foreground"><tr><th scope="col" className="px-4 py-3 font-semibold">Title</th><th scope="col" className="px-4 py-3 font-semibold">Category</th><th scope="col" className="px-4 py-3 font-semibold">Date</th><th scope="col" className="px-4 py-3 font-semibold">Status</th></tr></thead>
            <tbody>
              {entries.length ? entries.map((entry) => <tr key={entry.slug} className="border-b border-border last:border-0"><td className="px-4 py-4"><span className="font-semibold text-foreground">{process.env.VERCEL_ENV === 'production' ? <Link href={`/admin/news/editor?slug=${encodeURIComponent(entry.slug)}`} className="underline-offset-4 hover:text-primary hover:underline">{entry.title}</Link> : entry.title}</span><span className="mt-1 block text-xs text-muted-foreground">/news/{entry.slug}</span></td><td className="px-4 py-4 text-muted-foreground">{entry.data.category}</td><td className="px-4 py-4 text-muted-foreground">{entry.data.date ? formatDate(entry.data.date) : '—'}</td><td className="px-4 py-4"><span className={`inline-flex rounded-sm px-2 py-1 text-xs font-semibold ${entry.data.status === 'published' ? 'bg-primary/10 text-primary' : 'border border-border text-muted-foreground'}`}>{entry.data.status === 'published' ? 'Published' : 'Draft'}</span></td></tr>) : <tr><td colSpan={4} className="px-4 py-12 text-center text-muted-foreground">No posts yet. Start a draft in the CMS Editor tab.</td></tr>}
            </tbody>
          </table>
        </div>
      </Container>
    </section>
  </>
}
