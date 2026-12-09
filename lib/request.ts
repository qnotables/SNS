import 'server-only'

import { createHmac } from 'node:crypto'

export function clientIp(headers: Headers): string {
  return headers.get('x-real-ip') || headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown'
}

// IPs are personal data, so only a keyed hash is stored for rate limiting and audit.
export function hashIp(ip: string): string {
  const key = process.env.SNS_AUTH_SECRET || process.env.BETTER_AUTH_SECRET || 'sns-ip-hash'
  return createHmac('sha256', key).update(ip).digest('hex').slice(0, 32)
}
