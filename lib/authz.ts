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
  'news:manage': ['owner', 'editor'],
} as const satisfies Record<string, readonly StaffRole[]>

export type Permission = keyof typeof permissionRoles
export type Staff = { userId: string; email: string; name: string; role: StaffRole }

export type StaffState =
  | { kind: 'anonymous' }
  | { kind: 'not_staff' }
  | { kind: 'unverified'; userId: string; email: string; role: StaffRole }
  | { kind: 'staff'; staff: Staff }

export function can(staff: Pick<Staff, 'role'>, permission: Permission): boolean {
  return (permissionRoles[permission] as readonly StaffRole[]).includes(staff.role)
}

const getSession = cache(async () => auth.api.getSession({ headers: await headers() }))

/**
 * Resolves the signed-in user's staff standing once per request. A role is only granted
 * after the account's email ownership has been verified; unverified staff can sign in
 * but can only reach the verification page, so no one is locked out.
 */
export const getStaffState = cache(async (): Promise<StaffState> => {
  const session = await getSession()
  if (!session?.user) return { kind: 'anonymous' }
  const role = await findStaffRole(session.user.email)
  if (!role) return { kind: 'not_staff' }
  const email = session.user.email.toLowerCase()
  if (!session.user.emailVerified) return { kind: 'unverified', userId: session.user.id, email, role }
  return { kind: 'staff', staff: { userId: session.user.id, email, name: session.user.name, role } }
})

export const getStaff = cache(async (): Promise<Staff | null> => {
  const state = await getStaffState()
  return state.kind === 'staff' ? state.staff : null
})

/** For route handlers: returns the staff member when permitted, otherwise a 401/403 status. */
export async function authorize(permission: Permission): Promise<{ staff: Staff } | { status: 401 | 403 }> {
  const state = await getStaffState()
  if (state.kind === 'anonymous') return { status: 401 }
  if (state.kind !== 'staff' || !can(state.staff, permission)) return { status: 403 }
  return { staff: state.staff }
}

/** For server components: redirects instead of rendering protected data. */
export async function requireStaffPage(permission: Permission): Promise<Staff> {
  const state = await getStaffState()
  if (state.kind === 'anonymous') redirect('/sign-in')
  if (state.kind === 'unverified') redirect('/admin/verify-email')
  if (state.kind === 'not_staff' || !can(state.staff, permission)) redirect('/admin')
  return state.staff
}
