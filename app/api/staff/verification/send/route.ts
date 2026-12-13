import { NextResponse } from 'next/server'
import { guardRequest } from '@/lib/abuse-guard'
import { recordAudit } from '@/lib/audit'
import { getStaffState } from '@/lib/authz'
import { sendTransactionalEmail } from '@/lib/mailer'
import { withinRateLimit } from '@/lib/rate-limit'
import { publicOrigin } from '@/lib/request'
import { issueStaffToken } from '@/lib/staff-tokens'

/** Sends a single-use verification link to the signed-in staff member's own address. */
export async function POST(request: Request) {
  const blocked = await guardRequest(request, { bucket: 'verify-send-ip', limit: 10, windowSeconds: 3600, failMode: 'closed' })
  if (blocked) return blocked

  const state = await getStaffState()
  if (state.kind === 'anonymous') return NextResponse.json({ error: 'Sign in required.' }, { status: 401 })
  if (state.kind === 'staff') return NextResponse.json({ error: 'Your email is already verified.' }, { status: 409 })
  if (state.kind !== 'unverified') return NextResponse.json({ error: 'You do not have permission for this action.' }, { status: 403 })

  if (!(await withinRateLimit(`verify-send-user:${state.userId}`, 3, 3600, 'closed'))) {
    return NextResponse.json({ error: 'A verification link was sent recently. Check your inbox or try again in an hour.' }, { status: 429 })
  }

  const { token, expiresAt } = await issueStaffToken({ purpose: 'verify_email', email: state.email, createdBy: state.email })
  const link = `${publicOrigin(request.headers)}/staff/verify?token=${token}`
  try {
    await sendTransactionalEmail({
      to: state.email,
      purpose: 'staff-verify-email',
      subject: 'Confirm your Shepherds Not Sheep staff email',
      text: `Confirm that this email address belongs to you to finish activating your staff access.\n\n${link}\n\nThis link works once and expires at ${expiresAt.toUTCString()}. If you did not request it, you can ignore this message.`,
    })
  } catch {
    return NextResponse.json({ error: 'We could not send the email right now. Please try again shortly.' }, { status: 502 })
  }

  await recordAudit({ userId: state.userId, email: state.email }, { action: 'staff.verification.sent', targetType: 'staff', targetId: state.email })
  return NextResponse.json({ ok: true })
}
