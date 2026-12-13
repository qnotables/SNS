import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import { authSecretForEnvironment } from './runtime-config'

export type CmsEditorRole = 'owner' | 'editor'
export type CmsEditorTokenPurpose = 'ticket' | 'session'

export type CmsEditorClaims = {
  audience: 'sns-cms-editor'
  purpose: CmsEditorTokenPurpose
  subject: string
  role: CmsEditorRole
  expiresAt: number
  nonce?: string
}

const cmsEditorRoles = new Set<CmsEditorRole>(['owner', 'editor'])
export const cmsEditorTicketParameter = '__sns_cms_ticket'
export const cmsEditorSessionCookie = 'sns_cms_editor_session'

function signCmsEditorClaims(claims: CmsEditorClaims, secret: string) {
  const payload = Buffer.from(JSON.stringify(claims)).toString('base64url')
  const signature = createHmac('sha256', secret).update(payload).digest('base64url')
  return `${payload}.${signature}`
}

export function createCmsEditorTicket(
  staff: { userId: string; role: string },
  secret = authSecretForEnvironment(),
  now = Date.now(),
) {
  if (!staff.userId || !cmsEditorRoles.has(staff.role as CmsEditorRole)) {
    throw new Error('CMS access requires the owner or editor role.')
  }

  return signCmsEditorClaims({
    audience: 'sns-cms-editor',
    purpose: 'ticket',
    subject: staff.userId,
    role: staff.role as CmsEditorRole,
    expiresAt: Math.floor(now / 1000) + 5 * 60,
    nonce: randomUUID(),
  }, secret)
}

export function createCmsEditorSession(claims: CmsEditorClaims, secret: string, now = Date.now()) {
  if (claims.purpose !== 'ticket' || !cmsEditorRoles.has(claims.role)) {
    throw new Error('CMS access ticket is invalid.')
  }

  return signCmsEditorClaims({
    audience: 'sns-cms-editor',
    purpose: 'session',
    subject: claims.subject,
    role: claims.role,
    expiresAt: Math.floor(now / 1000) + 15 * 60,
  }, secret)
}

export function verifyCmsEditorToken(
  token: string,
  secret: string,
  purpose: CmsEditorTokenPurpose,
  now = Date.now(),
): CmsEditorClaims | null {
  if (token.length > 4096) return null
  const [payload, signature, extra] = token.split('.')
  if (!payload || !signature || extra) return null

  const expected = createHmac('sha256', secret).update(payload).digest()
  const received = Buffer.from(signature, 'base64url')
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) return null

  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Partial<CmsEditorClaims>
    if (
      claims.audience !== 'sns-cms-editor' ||
      claims.purpose !== purpose ||
      typeof claims.subject !== 'string' || !claims.subject ||
      !cmsEditorRoles.has(claims.role as CmsEditorRole) ||
      !Number.isSafeInteger(claims.expiresAt) ||
      (claims.expiresAt ?? 0) <= Math.floor(now / 1000) ||
      (purpose === 'ticket' && (typeof claims.nonce !== 'string' || !claims.nonce))
    ) return null
    return claims as CmsEditorClaims
  } catch {
    return null
  }
}
