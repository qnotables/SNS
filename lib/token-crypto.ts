import { createHash, randomBytes } from 'node:crypto'

// 256 bits from the OS CSPRNG, URL-safe. The raw value is only ever placed in an email link.
export function generateToken(): string {
  return randomBytes(32).toString('base64url')
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex')
}

export function isWellFormedToken(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value)
}

export const tokenLifetimes = {
  invite: 72 * 60,
  verify_email: 30,
} as const
