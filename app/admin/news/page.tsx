import type { Metadata } from 'next'
import Link from 'next/link'
import { ArrowUpRight, FileText, Newspaper } from 'lucide-react'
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
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex items-center gap-4 border border-border bg-card p-5"><span className="flex size-11 items-center justify-center bg-primary/10 text-primary"><FileText aria-hidden="true" className="size-5" /></span><div><p className="text-sm text-muted-foreground">Drafts</p><p className="text-2xl font-semibold text-foreground">{drafts.length}</p></div></div>
          <div className="flex items-center gap-4 border border-border bg-card p-5"><span className="flex size-11 items-center justify-center bg-primary/10 text-primary"><Newspaper aria-hidden="true" className="size-5" /></span><div><p className="text-sm text-muted-foreground">Published</p><p className="text-2xl font-semibold text-foreground">{published.length}</p></div></div>
        </div>
        <aside className="mt-6 border-l-4 border-primary bg-card p-5 sm:p-6">
          <h2 className="text-lg font-semibold text-foreground">Open the CMS Editor tab to write</h2>
          <p className="mt-2 max-w-3xl leading-7 text-muted-foreground">The dedicated editor supports rich Markdown, cover image uploads, categories, tags, featured stories, drafts, and publish status. Save an entry as <strong className="font-semibold text-foreground">Published</strong> to add it to News & Updates. Content is stored as Markdown files and reviewed through the normal Git workflow.</p>
          <p className="mt-3 text-sm text-muted-foreground">Before publishing, confirm dates, image descriptions, links, and every factual claim. Do not include private veteran, donor, or staff information.</p>
        </aside>
        <div className="mt-8 flex flex-wrap items-center justify-between gap-4">
          <h2 className="font-display text-2xl text-foreground">All entries</h2>
          <Link href="/news" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-primary underline-offset-4 hover:underline">View public News & Updates <ArrowUpRight aria-hidden="true" className="size-4" /></Link>
        </div>
        <div className="mt-4 overflow-x-auto border border-border bg-card">
          <table className="w-full min-w-[640px] text-left text-sm">
            <caption className="sr-only">News article drafts and published entries</caption>
            <thead className="border-b border-border bg-primary text-primary-foreground"><tr><th scope="col" className="px-4 py-3 font-semibold">Title</th><th scope="col" className="px-4 py-3 font-semibold">Category</th><th scope="col" className="px-4 py-3 font-semibold">Date</th><th scope="col" className="px-4 py-3 font-semibold">Status</th></tr></thead>
            <tbody>
              {entries.length ? entries.map((entry) => <tr key={entry.slug} className="border-b border-border last:border-0"><td className="px-4 py-4"><span className="font-semibold text-foreground">{entry.title}</span><span className="mt-1 block text-xs text-muted-foreground">/news/{entry.slug}</span></td><td className="px-4 py-4 text-muted-foreground">{entry.data.category}</td><td className="px-4 py-4 text-muted-foreground">{entry.data.date ? formatDate(entry.data.date) : '—'}</td><td className="px-4 py-4"><span className={`inline-flex rounded-sm px-2 py-1 text-xs font-semibold ${entry.data.status === 'published' ? 'bg-primary/10 text-primary' : 'border border-border text-muted-foreground'}`}>{entry.data.status === 'published' ? 'Published' : 'Draft'}</span></td></tr>) : <tr><td colSpan={4} className="px-4 py-12 text-center text-muted-foreground">No posts yet. Start a draft in the CMS Editor tab.</td></tr>}
            </tbody>
          </table>
        </div>
      </Container>
    </section>
  </>
}
