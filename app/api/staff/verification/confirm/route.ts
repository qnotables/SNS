import { sql } from 'drizzle-orm'
import { NextResponse } from 'next/server'
import { guardRequest } from '@/lib/abuse-guard'
import { readJson } from '@/lib/admin-response'
import { recordAudit } from '@/lib/audit'
import { db } from '@/lib/db'
import { user } from '@/lib/db/schema'
import { consumeStaffToken } from '@/lib/staff-tokens'

// POST only: email security scanners prefetch GET links, which would burn a single-use token.
export async function POST(request: Request) {
  const blocked = await guardRequest(request, { bucket: 'verify-confirm', limit: 10, windowSeconds: 600, failMode: 'closed' })
  if (blocked) return blocked

  const body = await readJson(request)
  const consumed = await consumeStaffToken(body?.token, 'verify_email')
  if (!consumed) {
    return NextResponse.json({ error: 'This verification link is invalid, expired, or already used. Sign in to request a new one.' }, { status: 400 })
  }

  await db.update(user).set({ emailVerified: true, updatedAt: new Date() }).where(sql`lower(${user.email}) = ${consumed.email}`)
  await recordAudit(null, { action: 'staff.verification.confirmed', targetType: 'staff', targetId: consumed.email })
  return NextResponse.json({ ok: true })
}
