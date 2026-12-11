import { randomUUID } from 'node:crypto'
import { checkBotId } from 'botid/server'
import { NextResponse } from 'next/server'
import { Resend } from 'resend'
import { db } from '@/lib/db'
import { inquiries } from '@/lib/db/schema'
import { withinRateLimit } from '@/lib/rate-limit'
import { clientIp, hashIp } from '@/lib/request'
import { cleanText, escapeHtml, isEmail } from '@/lib/validation'

type InquiryType = 'assistance' | 'involve' | 'contact'

type FieldRow = { label: string; value: string }

const MAX_FIELD_LENGTH = 4000

function clean(value: unknown): string {
  return cleanText(value, MAX_FIELD_LENGTH)
}

type InquiryRecord = {
  inquiryType: InquiryType
  name: string | null
  email: string | null
  phone: string | null
  city: string | null
  subject: string | null
  need: string | null
  role: string | null
  skills: string | null
  availability: string | null
  heardFrom: string | null
  message: string
}

function buildRows(type: InquiryType, body: Record<string, unknown>): { rows: FieldRow[]; error?: string; replyTo?: string; record?: InquiryRecord } {
  const name = clean(body.name)
  const email = clean(body.email)
  const phone = clean(body.phone)
  const city = clean(body.city)
  const message = clean(body.message)

  if (email && !isEmail(email)) return { rows: [], error: 'Please enter a valid email address.' }

  if (type === 'assistance') {
    const need = clean(body.need)
    const heardFrom = clean(body.heardFrom)
    if (!need) return { rows: [], error: 'Please choose the kind of help you need most right now.' }
    if (!email && !phone) return { rows: [], error: 'Please share a phone number or an email so we can reach you.' }
    if (!message) return { rows: [], error: 'Please add a short description so we understand your situation.' }
    return {
      rows: [
        { label: 'Most urgent need', value: need },
        { label: 'Name', value: name || 'Not provided' },
        { label: 'City / region', value: city || 'Not provided' },
        { label: 'Phone', value: phone || 'Not provided' },
        { label: 'Email', value: email || 'Not provided' },
        { label: 'How they heard about us', value: heardFrom || 'Not provided' },
        { label: 'Description', value: message },
      ],
      replyTo: email || undefined,
      record: {
        inquiryType: type,
        name: name || null,
        email: email || null,
        phone: phone || null,
        city: city || null,
        subject: null,
        need,
        role: null,
        skills: null,
        availability: null,
        heardFrom: heardFrom || null,
        message,
      },
    }
  }

  if (type === 'involve') {
    const role = clean(body.role)
    const skills = clean(body.skills)
    const availability = clean(body.availability)
    if (!role) return { rows: [], error: 'Please choose how you would like to get involved.' }
    if (!name) return { rows: [], error: 'Please share your name.' }
    if (!email || !isEmail(email)) return { rows: [], error: 'Please share a valid email so we can follow up.' }
    return {
      rows: [
        { label: 'Role', value: role },
        { label: 'Name', value: name },
        { label: 'Email', value: email },
        { label: 'City / region', value: city || 'Not provided' },
        { label: 'Skills', value: skills || 'Not provided' },
        { label: 'Hours / availability', value: availability || 'Not provided' },
        { label: 'Message', value: message || 'Not provided' },
      ],
      replyTo: email,
      record: {
        inquiryType: type,
        name,
        email,
        phone: null,
        city: city || null,
        subject: null,
        need: null,
        role,
        skills: skills || null,
        availability: availability || null,
        heardFrom: null,
        message: message || 'Not provided',
      },
    }
  }

  const subject = clean(body.subject)
  if (!name) return { rows: [], error: 'Please share your name.' }
  if (!email || !isEmail(email)) return { rows: [], error: 'Please share a valid email so we can respond.' }
  if (!message) return { rows: [], error: 'Please add a message.' }
  return {
    rows: [
      { label: 'Name', value: name },
      { label: 'Email', value: email },
      { label: 'Phone', value: phone || 'Not provided' },
      { label: 'Subject', value: subject || 'General inquiry' },
      { label: 'Message', value: message },
    ],
    replyTo: email,
    record: {
      inquiryType: type,
      name,
      email,
      phone: phone || null,
      city: null,
      subject: subject || null,
      need: null,
      role: null,
      skills: null,
      availability: null,
      heardFrom: null,
      message,
    },
  }
}

const subjectByType: Record<InquiryType, string> = {
  assistance: 'New veteran assistance request',
  involve: 'New get involved inquiry',
  contact: 'New contact message',
}

export async function POST(request: Request) {
  const toEmail = process.env.CONTACT_TO_EMAIL
  const domain = process.env.RESEND_EMAIL_DOMAIN
  const apiKey = process.env.RESEND_API_KEY

  let body: Record<string, unknown>
  try {
    body = (await request.json()) as Record<string, unknown>
  } catch {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })
  }

  const type = clean(body.type) as InquiryType
  if (type !== 'assistance' && type !== 'involve' && type !== 'contact') {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })
  }

  // Honeypot: ignore anything that fills the hidden company field.
  if (clean(body.company)) {
    return NextResponse.json({ ok: true })
  }

  const { rows, error, replyTo, record } = buildRows(type, body)
  if (error || !record) {
    return NextResponse.json({ error: error || 'Invalid request.' }, { status: 400 })
  }

  if ((await checkBotId()).isBot) {
    return NextResponse.json(
      { error: 'We could not verify this submission. Please refresh the page and try again, or email contact@shepherdsnotsheep.org. If you are in crisis, call 988 and press 1.' },
      { status: 403 },
    )
  }

  // Assistance requests fail open: if the limiter's database is unavailable, a veteran asking
  // for help still gets through. Contact and volunteer forms fail closed.
  const failMode = type === 'assistance' ? 'open' : 'closed'
  if (!(await withinRateLimit(`inquiry:${hashIp(clientIp(request.headers))}`, 5, 600, failMode))) {
    return NextResponse.json(
      { error: 'We received several messages from this connection. Please wait a few minutes and try again. If you are in crisis, call 988 and press 1.' },
      { status: 429 },
    )
  }

  await db.insert(inquiries).values({ id: randomUUID(), ...record })

  // The record is already saved; a global hourly cap only limits notification email volume
  // (and Resend quota) during a flood. Staff still see every submission in the inbox.
  if (!toEmail || !domain || !apiKey || !(await withinRateLimit('inquiry-notifications:global', 60, 3600, 'closed'))) {
    return NextResponse.json({ ok: true, emailSent: false })
  }

  const resend = new Resend(apiKey)
  const heading = subjectByType[type]
  const html = `<div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;color:#172936;line-height:1.6"><h2 style="margin:0 0 16px">${escapeHtml(heading)}</h2><table style="border-collapse:collapse;width:100%">${rows
    .map(
      (row) =>
        `<tr><td style="padding:8px 12px;border:1px solid #e5e1d8;background:#f4f0e8;font-weight:600;vertical-align:top;width:180px">${escapeHtml(row.label)}</td><td style="padding:8px 12px;border:1px solid #e5e1d8;white-space:pre-wrap">${escapeHtml(row.value)}</td></tr>`,
    )
    .join('')}</table><p style="margin-top:16px;color:#5b6670;font-size:13px">Submitted from the Shepherds Not Sheep website.</p></div>`
  const text = `${heading}\n\n${rows.map((row) => `${row.label}: ${row.value}`).join('\n')}\n\nSubmitted from the Shepherds Not Sheep website.`

  const { error: sendError } = await resend.emails.send({
    from: `Shepherds Not Sheep <notifications@${domain}>`,
    to: [toEmail],
    replyTo: replyTo,
    subject: heading,
    html,
    text,
  })

  if (sendError) {
    console.error('Resend notification failed after inquiry was saved:', sendError.name)
    return NextResponse.json({ ok: true, emailSent: false })
  }

  return NextResponse.json({ ok: true, emailSent: true })
}
