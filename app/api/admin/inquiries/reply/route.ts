import { randomUUID } from 'node:crypto'
import { and, eq, isNull } from 'drizzle-orm'
import { NextResponse } from 'next/server'
import { Resend } from 'resend'
import { denied, readJson } from '@/lib/admin-response'
import { recordAudit } from '@/lib/audit'
import { authorize } from '@/lib/authz'
import { db } from '@/lib/db'
import { inquiryReplies, inquiries } from '@/lib/db/schema'
import { cleanText, escapeHtml, isRecordId } from '@/lib/validation'

const MAX_SUBJECT_LENGTH = 200
const MAX_MESSAGE_LENGTH = 12000

export async function POST(request: Request) {
  const result = await authorize('email:send')
  if ('status' in result) return denied(result.status)

  const body = await readJson(request)
  if (!body) return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })

  const inquiryId = cleanText(body.inquiryId, 100)
  const subject = cleanText(body.subject, MAX_SUBJECT_LENGTH)
  const message = cleanText(body.message, MAX_MESSAGE_LENGTH)
  if (!isRecordId(inquiryId) || !subject || !message) {
    return NextResponse.json({ error: 'Inquiry, subject, and message are required.' }, { status: 400 })
  }

  const [inquiry] = await db.select().from(inquiries).where(and(eq(inquiries.id, inquiryId), isNull(inquiries.deletedAt))).limit(1)
  if (!inquiry?.email) {
    return NextResponse.json({ error: 'This inquiry does not have a reply email address.' }, { status: 400 })
  }

  const replyId = randomUUID()
  const apiKey = process.env.RESEND_API_KEY
  const domain = process.env.RESEND_EMAIL_DOMAIN
  if (!apiKey || !domain) {
    await db.insert(inquiryReplies).values({ id: replyId, inquiryId, recipientEmail: inquiry.email, subject, message, status: 'failed', errorMessage: 'Email service is not configured.' })
    return NextResponse.json({ error: 'Email service is not configured in this environment.' }, { status: 503 })
  }

  const resend = new Resend(apiKey)
  const { data, error } = await resend.emails.send(
    {
      from: `Shepherds Not Sheep <contact@${domain}>`,
      to: [inquiry.email],
      subject,
      text: message,
      html: `<div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;color:#172936;line-height:1.6;white-space:pre-wrap">${escapeHtml(message)}</div>`,
    },
    { idempotencyKey: `inquiry-reply/${replyId}` },
  )

  await db.insert(inquiryReplies).values({
    id: replyId,
    inquiryId,
    recipientEmail: inquiry.email,
    subject,
    message,
    status: error ? 'failed' : 'sent',
    resendId: data?.id ?? null,
    errorMessage: error?.message ?? null,
  })
  await recordAudit(result.staff, { action: error ? 'inquiry.reply.failed' : 'inquiry.reply.sent', targetType: 'inquiry', targetId: inquiryId })

  if (error) {
    console.error('Inquiry reply failed:', error.name)
    return NextResponse.json({ error: 'The reply could not be sent. Check the email service configuration.' }, { status: 502 })
  }

  return NextResponse.json({ ok: true, id: data?.id })
}
