import 'server-only'

import { createHmac } from 'node:crypto'
import { authSecretForEnvironment } from '@/lib/runtime-config'
import { siteUrl } from '@/lib/seo'

export function clientIp(headers: Headers): string {
  return headers.get('x-real-ip') || headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown'
}

// IPs are personal data, so only a keyed hash is stored for rate limiting and audit.
export function hashIp(ip: string): string {
  return createHmac('sha256', authSecretForEnvironment()).update(ip).digest('hex').slice(0, 32)
}

/** Absolute origin for links in emails and redirects. Production always uses the canonical domain. */
export function publicOrigin(headers: Headers): string {
  if (process.env.VERCEL_ENV === 'production') return siteUrl
  const host = headers.get('x-forwarded-host') ?? headers.get('host')
  const protocol = headers.get('x-forwarded-proto') ?? 'https'
  if (host) return `${protocol}://${host}`
  return process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : 'http://localhost:3000'
}
