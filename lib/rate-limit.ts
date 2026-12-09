import 'server-only'

import { pool } from '@/lib/db'

/**
 * Fixed-window limiter stored in Postgres so it holds across serverless instances.
 * Fails open: a database hiccup must never block a veteran from asking for help.
 */
export async function withinRateLimit(key: string, limit: number, windowSeconds: number): Promise<boolean> {
  try {
    const result = await pool.query<{ count: number }>(
      `insert into rate_limits (key, count, window_start) values ($1, 1, now())
       on conflict (key) do update set
         count = case when rate_limits.window_start < now() - make_interval(secs => $2) then 1 else rate_limits.count + 1 end,
         window_start = case when rate_limits.window_start < now() - make_interval(secs => $2) then now() else rate_limits.window_start end
       returning count`,
      [key, windowSeconds],
    )
    return result.rows[0].count <= limit
  } catch (error) {
    console.error('Rate limiter unavailable:', error instanceof Error ? error.message : 'unknown error')
    return true
  }
}
