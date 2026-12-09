import 'server-only'

import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { cache } from 'react'
import { auth } from '@/lib/auth'
import { findStaffRole, type StaffRole } from '@/lib/staff'

const permissionRoles = {
  'inquiries:read': ['owner', 'case_manager'],
  'inquiries:write': ['owner', 'case_manager'],
  'inquiries:delete': ['owner'],
  'inquiries:export': ['owner'],
  'donations:read': ['owner', 'finance'],
  'email:read': ['owner', 'case_manager'],
  'email:send': ['owner', 'case_manager'],
  'audit:read': ['owner'],
} as const satisfies Record<string, readonly StaffRole[]>

export type Permission = keyof typeof permissionRoles
export type Staff = { userId: string; email: string; name: string; role: StaffRole }

export function can(staff: Pick<Staff, 'role'>, permission: Permission): boolean {
  return (permissionRoles[permission] as readonly StaffRole[]).includes(staff.role)
}

/** Resolves the signed-in staff member once per request. Role comes from the server, never the client. */
const getSession = cache(async () => auth.api.getSession({ headers: await headers() }))

export const getStaff = cache(async (): Promise<Staff | null> => {
  const session = await getSession()
  if (!session?.user) return null
  const role = await findStaffRole(session.user.email)
  return role ? { userId: session.user.id, email: session.user.email.toLowerCase(), name: session.user.name, role } : null
})

/** For route handlers: returns the staff member when permitted, otherwise null (respond 401/403). */
export async function authorize(permission: Permission): Promise<{ staff: Staff } | { status: 401 | 403 }> {
  const session = await getSession()
  if (!session?.user) return { status: 401 }
  const staff = await getStaff()
  if (!staff || !can(staff, permission)) return { status: 403 }
  return { staff }
}

/** For server components: redirects instead of rendering protected data. */
export async function requireStaffPage(permission: Permission): Promise<Staff> {
  const staff = await getStaff()
  if (!staff) redirect('/sign-in')
  if (!can(staff, permission)) redirect('/admin')
  return staff
}
