export type FailMode = 'open' | 'closed'

export const rateLimitCounterSql = `insert into rate_limits (key, count, window_start) values ($1, $3, now())
  on conflict (key) do update set
    count = case when rate_limits.window_start < now() - make_interval(secs => $2) then $3 else rate_limits.count + $3 end,
    window_start = case when rate_limits.window_start < now() - make_interval(secs => $2) then now() else rate_limits.window_start end
  returning count`

/**
 * Applies a limit to a counter read. When the counter store is unavailable, `closed`
 * denies the request (sensitive endpoints) and `open` allows it (crisis-adjacent intake,
 * where blocking a veteran is worse than accepting extra spam).
 */
export async function evaluateRateLimit(readCount: () => Promise<number>, limit: number, failMode: FailMode): Promise<boolean> {
  try {
    return (await readCount()) <= limit
  } catch (error) {
    console.error(`Rate limiter unavailable (failing ${failMode}):`, error instanceof Error ? error.name : 'unknown')
    return failMode === 'open'
  }
}
