import { randomUUID } from 'node:crypto'
import { NextResponse } from 'next/server'
import { Resend } from 'resend'
import { denied, readJson } from '@/lib/admin-response'
import { recordAudit } from '@/lib/audit'
import { authorize } from '@/lib/authz'
import { db } from '@/lib/db'
import { mailOutbox, outboundEmails } from '@/lib/db/schema'
import { emailPattern } from '@/lib/validation'
import { withinRateLimit } from '@/lib/rate-limit'

const MAX_RECIPIENTS = 50
const STAFF_RECIPIENTS_PER_HOUR = 100
const GLOBAL_RECIPIENTS_PER_HOUR = 500

function emailsFrom(value: unknown) {
  return String(value ?? '')
    .split(/[\s,;]+/)
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean)
}

export async function POST(request: Request) {
  const authorization = await authorize('email:send')
  if ('status' in authorization) return denied(authorization.status)

  const body = await readJson(request)
  if (!body) return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })

  const from = String(body.from ?? '').trim()
  const to = emailsFrom(body.to)
  const cc = emailsFrom(body.cc)
  const subject = String(body.subject ?? '').trim()
  const textBody = String(body.textBody ?? '').trim()
  const htmlBody = String(body.htmlBody ?? '').trim()
  const domain = process.env.RESEND_EMAIL_DOMAIN?.trim().toLowerCase()

  if (!from || !emailPattern.test(from) || !domain || from.toLowerCase().split('@')[1] !== domain) return NextResponse.json({ error: `From must use a verified @${domain || 'sending'} domain.` }, { status: 400 })
  if (!to.length || to.some((email) => !emailPattern.test(email)) || cc.some((email) => !emailPattern.test(email))) return NextResponse.json({ error: 'Enter valid To and CC email addresses.' }, { status: 400 })
  if (to.length + cc.length > MAX_RECIPIENTS) return NextResponse.json({ error: `Send to at most ${MAX_RECIPIENTS} recipients at a time.` }, { status: 400 })
  if (!subject || subject.length > 200) return NextResponse.json({ error: 'Subject is required and must be 200 characters or fewer.' }, { status: 400 })
  if (!textBody && !htmlBody) return NextResponse.json({ error: 'Add a text or HTML body.' }, { status: 400 })
  if (htmlBody.length > 500_000 || textBody.length > 100_000) return NextResponse.json({ error: 'The email body is too large.' }, { status: 400 })

  const id = randomUUID()
  const recipientCount = to.length + cc.length
  const staffLimitKey = `admin-email:staff:${authorization.staff.userId}`
  if (!(await withinRateLimit(staffLimitKey, STAFF_RECIPIENTS_PER_HOUR, 3600, 'closed', recipientCount))) {
    return NextResponse.json({ error: 'Email sending limit reached or unavailable. Try again later.' }, { status: 429 })
  }
  if (!(await withinRateLimit('admin-email:global', GLOBAL_RECIPIENTS_PER_HOUR, 3600, 'closed', recipientCount))) {
    return NextResponse.json({ error: 'Email sending limit reached or unavailable. Try again later.' }, { status: 429 })
  }

  if (process.env.VERCEL_ENV !== 'production') {
    await db.insert(mailOutbox).values({
      id,
      toEmail: [...to, ...cc].join(', '),
      subject,
      textBody: textBody || htmlBody,
      purpose: 'admin-email',
    })
    await recordAudit(authorization.staff, { action: 'email.send.sandboxed', targetType: 'outbound_email', targetId: id, metadata: { recipients: recipientCount } })
    return NextResponse.json({ ok: true, id, sandbox: true })
  }

  const apiKey = process.env.RESEND_API_KEY
  if (!apiKey) return NextResponse.json({ error: 'Email service is not configured.' }, { status: 503 })

  const resend = new Resend(apiKey)
  const emailPayload = htmlBody
    ? { from, to, ...(cc.length ? { cc } : {}), subject, html: htmlBody, ...(textBody ? { text: textBody } : {}) }
    : { from, to, ...(cc.length ? { cc } : {}), subject, text: textBody }
  const result = await resend.emails.send(emailPayload, { idempotencyKey: `admin-email/${id}` })

  await recordAudit(authorization.staff, { action: result.error ? 'email.send.failed' : 'email.send', targetType: 'outbound_email', targetId: id, metadata: { recipients: to.length + cc.length } })

  if (result.error) {
    console.error('Resend email send failed:', result.error.name)
    await db.insert(outboundEmails).values({ id, fromEmail: from, toEmails: to.join(', '), ccEmails: cc.length ? cc.join(', ') : null, subject, textBody: textBody || null, htmlBody: htmlBody || null, status: 'failed', errorMessage: result.error.message })
    const statusCode = typeof result.error.statusCode === 'number' ? result.error.statusCode : undefined
    return NextResponse.json(
      { success: false, error: result.error.message, ...(statusCode === undefined ? {} : { statusCode }) },
      { status: 502 },
    )
  }

  await db.insert(outboundEmails).values({ id, resendId: result.data?.id, fromEmail: from, toEmails: to.join(', '), ccEmails: cc.length ? cc.join(', ') : null, subject, textBody: textBody || null, htmlBody: htmlBody || null, status: 'sent' })
  return NextResponse.json({ ok: true, id })
}
