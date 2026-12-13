import 'server-only'

import { pool } from '@/lib/db'
import { evaluateRateLimit, rateLimitCounterSql, type FailMode } from '@/lib/rate-limit-core'

/** Fixed-window limiter stored in Postgres so it holds across serverless instances. */
export async function withinRateLimit(key: string, limit: number, windowSeconds: number, failMode: FailMode = 'closed', weight = 1): Promise<boolean> {
  if (!Number.isSafeInteger(weight) || weight < 1) return false
  const allowed = await evaluateRateLimit(async () => {
    const result = await pool.query<{ count: number }>(rateLimitCounterSql, [key, windowSeconds, weight])
    return result.rows[0].count
  }, limit, failMode)
  return allowed
}
