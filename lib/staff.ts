import 'server-only'

import { and, eq, isNull } from 'drizzle-orm'
import { db } from '@/lib/db'
import { staffMembers } from '@/lib/db/schema'

export const staffRoles = ['owner', 'case_manager', 'finance', 'editor'] as const
export type StaffRole = (typeof staffRoles)[number]

export const roleLabels: Record<StaffRole, string> = {
  owner: 'Owner',
  case_manager: 'Case manager',
  finance: 'Finance',
  editor: 'Content editor',
}

function isStaffRole(value: string): value is StaffRole {
  return (staffRoles as readonly string[]).includes(value)
}

/** ADMIN_EMAIL is the bootstrap owner; everyone else needs an active staff_members row. */
export async function findStaffRole(email: string): Promise<StaffRole | null> {
  const normalized = email.trim().toLowerCase()
  const bootstrapOwner = process.env.ADMIN_EMAIL?.trim().toLowerCase()
  if (bootstrapOwner && normalized === bootstrapOwner) return 'owner'

  const [row] = await db
    .select({ role: staffMembers.role })
    .from(staffMembers)
    .where(and(eq(staffMembers.email, normalized), isNull(staffMembers.revokedAt)))
    .limit(1)
  return row && isStaffRole(row.role) ? row.role : null
}
