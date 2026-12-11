import { NextResponse } from 'next/server'
import { APIError } from 'better-auth/api'
import { guardRequest } from '@/lib/abuse-guard'
import { readJson } from '@/lib/admin-response'
import { recordAudit } from '@/lib/audit'
import { auth, INVITE_TOKEN_HEADER } from '@/lib/auth'
import { findActiveToken } from '@/lib/staff-tokens'
import { cleanText } from '@/lib/validation'

const invalidInvite = 'This invitation link is invalid, expired, or already used. Ask an owner to send a new one.'

export async function POST(request: Request) {
  const blocked = await guardRequest(request, { bucket: 'invite-accept', limit: 10, windowSeconds: 600, failMode: 'closed' })
  if (blocked) return blocked

  const body = await readJson(request)
  const token = body?.token
  const name = cleanText(body?.name, 120)
  const password = typeof body?.password === 'string' ? body.password : ''
  if (!name || password.length < 12 || password.length > 128) {
    return NextResponse.json({ error: 'Enter your name and a password of 12 to 128 characters.' }, { status: 400 })
  }

  const invite = await findActiveToken(token, 'invite')
  if (!invite) return NextResponse.json({ error: invalidInvite }, { status: 400 })

  try {
    await auth.api.signUpEmail({ body: { email: invite.email, password, name }, headers: new Headers({ [INVITE_TOKEN_HEADER]: String(token) }) })
  } catch (error) {
    if (error instanceof APIError && /exist/i.test(error.message)) {
      return NextResponse.json({ error: 'An account already exists for this invitation. Please sign in.' }, { status: 409 })
    }
    return NextResponse.json({ error: invalidInvite }, { status: 400 })
  }

  await recordAudit(null, { action: 'staff.invite.accepted', targetType: 'staff', targetId: invite.email })
  return NextResponse.json({ ok: true })
}
