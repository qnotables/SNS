import type { Metadata } from 'next'
import { desc, inArray, isNull } from 'drizzle-orm'
import { AdminNav } from '@/components/admin/admin-nav'
import { InquiryActions } from '@/components/admin/inquiry-actions'
import { InquiryReplyForm } from '@/components/admin/inquiry-reply-form'
import { Container, PageHero } from '@/components/site-sections'
import { recordAudit } from '@/lib/audit'
import { can, requireStaffPage } from '@/lib/authz'
import { db } from '@/lib/db'
import { inquiryNotes, inquiries } from '@/lib/db/schema'

export const metadata: Metadata = { title: 'Inquiry inbox' }

export default async function AdminInquiriesPage() {
  const staff = await requireStaffPage('inquiries:read')

  const rows = await db.select().from(inquiries).where(isNull(inquiries.deletedAt)).orderBy(desc(inquiries.createdAt)).limit(500)
  const notes = rows.length ? await db.select().from(inquiryNotes).where(inArray(inquiryNotes.inquiryId, rows.map((row) => row.id))).orderBy(desc(inquiryNotes.createdAt)) : []
  const notesByInquiry = new Map<string, typeof notes>()
  for (const note of notes) notesByInquiry.set(note.inquiryId, [...(notesByInquiry.get(note.inquiryId) || []), note])
  await recordAudit(staff, { action: 'inquiry.list.view', targetType: 'inquiry', metadata: { rows: rows.length } })

  const canReply = can(staff, 'email:send')
  const canWrite = can(staff, 'inquiries:write')
  const canArchive = can(staff, 'inquiries:delete')

  return (
    <>
      <PageHero eyebrow="Private dashboard" title="Inquiry inbox." description="Contact, assistance, and get-involved submissions. Veteran details are visible only to owners and case managers." />
      <section className="bg-[#ebe6dc] py-12 sm:py-20">
        <Container>
          <AdminNav staff={staff} current="/admin/inquiries" />
          <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
            <p className="text-sm text-charcoal/70">{rows.length} recent submissions</p>
            {can(staff, 'inquiries:export') && <a href="/api/admin/inquiries.csv" className="bg-navy px-4 py-2 text-sm font-semibold text-cream hover:bg-navy/90">Export CSV</a>}
          </div>
          <div className="overflow-x-auto border border-navy/15 bg-cream">
            <table className="w-full min-w-[1050px] text-left text-sm">
              <caption className="sr-only">Recent inquiries</caption>
              <thead className="border-b border-navy/15 bg-navy text-cream"><tr><th scope="col" className="px-4 py-4">Date</th><th scope="col" className="px-4 py-4">Type</th><th scope="col" className="px-4 py-4">Name</th><th scope="col" className="px-4 py-4">Email</th><th scope="col" className="px-4 py-4">Phone</th><th scope="col" className="px-4 py-4">Topic</th><th scope="col" className="px-4 py-4">Message</th><th scope="col" className="px-4 py-4">Follow-up</th></tr></thead>
              <tbody>
                {rows.length ? rows.map((row) => <tr key={row.id} className="border-b border-navy/10 align-top last:border-0"><td className="whitespace-nowrap px-4 py-4 text-charcoal/70">{row.createdAt.toLocaleString('en-US')}</td><td className="px-4 py-4 capitalize text-charcoal/70">{row.inquiryType}</td><td className="px-4 py-4 font-semibold text-navy">{row.name || 'Not provided'}</td><td className="px-4 py-4 text-charcoal/70">{row.email || '—'}</td><td className="px-4 py-4 text-charcoal/70">{row.phone || '—'}</td><td className="px-4 py-4 text-charcoal/70">{row.subject || row.need || row.role || '—'}</td><td className="max-w-[360px] whitespace-pre-wrap px-4 py-4 text-charcoal/80">{row.message}</td><td className="px-4 py-4"><div className="flex flex-col gap-4">{canReply && row.email ? <InquiryReplyForm inquiryId={row.id} recipientEmail={row.email} defaultSubject={`Re: ${row.subject || row.need || row.role || 'Your inquiry'}`} /> : null}<InquiryActions inquiryId={row.id} canWrite={canWrite} canArchive={canArchive} notes={(notesByInquiry.get(row.id) || []).map((note) => ({ id: note.id, note: note.note, createdAt: note.createdAt.toLocaleString('en-US') }))} /></div></td></tr>) : <tr><td colSpan={8} className="px-4 py-12 text-center text-charcoal/60">No inquiries yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </Container>
      </section>
    </>
  )
}
