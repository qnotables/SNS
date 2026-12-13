import type { Metadata } from 'next'
import { desc } from 'drizzle-orm'
import { AdminNav } from '@/components/admin/admin-nav'
import { Container, PageHero } from '@/components/site-sections'
import { requireStaffPage } from '@/lib/authz'
import { db } from '@/lib/db'
import { auditLog } from '@/lib/db/schema'

export const metadata: Metadata = { title: 'Audit log' }

export default async function AuditLogPage() {
  const staff = await requireStaffPage('audit:read')
  const entries = await db.select().from(auditLog).orderBy(desc(auditLog.createdAt)).limit(300)

  return <>
    <PageHero eyebrow="Private dashboard" title="Audit log." description="An append-only record of staff actions on private data. Entries store identifiers, not personal details." />
    <section className="bg-secondary py-12 sm:py-16">
      <Container>
        <AdminNav staff={staff} current="/admin/audit" />
        <div className="overflow-x-auto rounded-sm border border-border bg-card">
          <table className="w-full min-w-[760px] text-left text-sm">
            <caption className="sr-only">Most recent 300 audit entries</caption>
            <thead className="border-b border-border bg-primary text-primary-foreground">
              <tr><th scope="col" className="px-4 py-3 font-semibold">When</th><th scope="col" className="px-4 py-3 font-semibold">Who</th><th scope="col" className="px-4 py-3 font-semibold">Action</th><th scope="col" className="px-4 py-3 font-semibold">Target</th><th scope="col" className="px-4 py-3 font-semibold">Details</th></tr>
            </thead>
            <tbody>
              {entries.length ? entries.map((entry) => (
                <tr key={entry.id} className="border-b border-border align-top last:border-0">
                  <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">{entry.createdAt.toLocaleString('en-US')}</td>
                  <td className="px-4 py-3 text-foreground">{entry.actorEmail ?? 'unknown'}</td>
                  <td className="px-4 py-3 font-mono text-xs text-foreground">{entry.action}</td>
                  <td className="px-4 py-3 text-muted-foreground">{entry.targetType ? `${entry.targetType}${entry.targetId ? ` · ${entry.targetId.slice(0, 8)}` : ''}` : '—'}</td>
                  <td className="px-4 py-3 font-mono text-xs text-muted-foreground">{entry.metadata ? JSON.stringify(entry.metadata) : '—'}</td>
                </tr>
              )) : <tr><td colSpan={5} className="px-4 py-12 text-center text-muted-foreground">No audit entries yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </Container>
    </section>
  </>
}
