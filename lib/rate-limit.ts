import 'server-only'

import { pool } from '@/lib/db'
import { evaluateRateLimit, type FailMode } from '@/lib/rate-limit-core'

/** Fixed-window limiter stored in Postgres so it holds across serverless instances. */
export async function withinRateLimit(key: string, limit: number, windowSeconds: number, failMode: FailMode = 'closed'): Promise<boolean> {
  const allowed = await evaluateRateLimit(async () => {
    const result = await pool.query<{ count: number }>(
      `insert into rate_limits (key, count, window_start) values ($1, 1, now())
       on conflict (key) do update set
         count = case when rate_limits.window_start < now() - make_interval(secs => $2) then 1 else rate_limits.count + 1 end,
         window_start = case when rate_limits.window_start < now() - make_interval(secs => $2) then now() else rate_limits.window_start end
       returning count`,
      [key, windowSeconds],
    )
    return result.rows[0].count
  }, limit, failMode)
  return allowed
}
