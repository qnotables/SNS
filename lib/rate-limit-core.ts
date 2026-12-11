export type FailMode = 'open' | 'closed'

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
