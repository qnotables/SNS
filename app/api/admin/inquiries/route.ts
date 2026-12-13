import { randomUUID } from 'node:crypto'
import { and, eq, isNull } from 'drizzle-orm'
import { NextResponse } from 'next/server'
import { denied, readJson } from '@/lib/admin-response'
import { recordAudit } from '@/lib/audit'
import { authorize } from '@/lib/authz'
import { db } from '@/lib/db'
import { inquiryNotes, inquiries } from '@/lib/db/schema'
import { cleanText, isRecordId } from '@/lib/validation'

async function findActiveInquiry(inquiryId: string) {
  const [inquiry] = await db
    .select({ id: inquiries.id })
    .from(inquiries)
    .where(and(eq(inquiries.id, inquiryId), isNull(inquiries.deletedAt)))
    .limit(1)
  return inquiry
}

export async function POST(request: Request) {
  const result = await authorize('inquiries:write')
  if ('status' in result) return denied(result.status)

  const body = await readJson(request)
  if (!body) return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })

  const inquiryId = cleanText(body.inquiryId, 100)
  const note = cleanText(body.note, 5000)
  if (!isRecordId(inquiryId) || !note) return NextResponse.json({ error: 'Inquiry and note are required.' }, { status: 400 })
  if (!(await findActiveInquiry(inquiryId))) return NextResponse.json({ error: 'Inquiry not found.' }, { status: 404 })

  const [created] = await db.insert(inquiryNotes).values({ id: randomUUID(), inquiryId, note }).returning()
  await recordAudit(result.staff, { action: 'inquiry.note.create', targetType: 'inquiry', targetId: inquiryId })
  return NextResponse.json({ ok: true, note: created })
}

/** Soft delete: the record is hidden from staff views but retained so it can be recovered. */
export async function DELETE(request: Request) {
  const result = await authorize('inquiries:delete')
  if ('status' in result) return denied(result.status)

  const inquiryId = new URL(request.url).searchParams.get('inquiryId')?.trim() ?? ''
  if (!isRecordId(inquiryId)) return NextResponse.json({ error: 'Inquiry is required.' }, { status: 400 })
  if (!(await findActiveInquiry(inquiryId))) return NextResponse.json({ error: 'Inquiry not found.' }, { status: 404 })

  await db.update(inquiries).set({ deletedAt: new Date(), deletedBy: result.staff.email }).where(eq(inquiries.id, inquiryId))
  await recordAudit(result.staff, { action: 'inquiry.archive', targetType: 'inquiry', targetId: inquiryId })
  return NextResponse.json({ ok: true })
}
