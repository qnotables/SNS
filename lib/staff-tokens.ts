import 'server-only'

import { randomUUID } from 'node:crypto'
import { and, eq, gt, isNull } from 'drizzle-orm'
import { db } from '@/lib/db'
import { staffTokens } from '@/lib/db/schema'
import { generateToken, hashToken, isWellFormedToken, tokenLifetimes } from '@/lib/token-crypto'
import type { StaffRole } from '@/lib/staff'

export type StaffTokenPurpose = keyof typeof tokenLifetimes

/** Issues a new token and expires any earlier unused token for the same email and purpose. */
export async function issueStaffToken(input: { purpose: StaffTokenPurpose; email: string; role?: StaffRole | null; createdBy: string }) {
  const email = input.email.trim().toLowerCase()
  const token = generateToken()
  const expiresAt = new Date(Date.now() + tokenLifetimes[input.purpose] * 60_000)
  await db.transaction(async (tx) => {
    await tx
      .update(staffTokens)
      .set({ expiresAt: new Date() })
      .where(and(eq(staffTokens.email, email), eq(staffTokens.purpose, input.purpose), isNull(staffTokens.usedAt), gt(staffTokens.expiresAt, new Date())))
    await tx.insert(staffTokens).values({ id: randomUUID(), purpose: input.purpose, email, role: input.role ?? null, tokenHash: hashToken(token), expiresAt, createdBy: input.createdBy })
  })
  return { token, expiresAt }
}

/** Reads an active token without using it up (to show who an invitation is for). */
export async function findActiveToken(token: unknown, purpose: StaffTokenPurpose) {
  if (!isWellFormedToken(token)) return null
  const [row] = await db
    .select({ email: staffTokens.email, role: staffTokens.role, expiresAt: staffTokens.expiresAt })
    .from(staffTokens)
    .where(and(eq(staffTokens.tokenHash, hashToken(token)), eq(staffTokens.purpose, purpose), isNull(staffTokens.usedAt), gt(staffTokens.expiresAt, new Date())))
    .limit(1)
  return row ?? null
}

/**
 * Atomically marks a token used. Returns its email only if it was valid, unexpired, and
 * unused, and (when given) issued to `forEmail`. A mismatched email leaves the token intact.
 */
export async function consumeStaffToken(token: unknown, purpose: StaffTokenPurpose, forEmail?: string) {
  if (!isWellFormedToken(token)) return null
  const conditions = [eq(staffTokens.tokenHash, hashToken(token)), eq(staffTokens.purpose, purpose), isNull(staffTokens.usedAt), gt(staffTokens.expiresAt, new Date())]
  if (forEmail) conditions.push(eq(staffTokens.email, forEmail.trim().toLowerCase()))
  const [row] = await db
    .update(staffTokens)
    .set({ usedAt: new Date() })
    .where(and(...conditions))
    .returning({ email: staffTokens.email, role: staffTokens.role })
  return row ?? null
}
