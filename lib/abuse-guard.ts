import 'server-only'

import { checkBotId } from 'botid/server'
import { NextResponse } from 'next/server'
import type { FailMode } from '@/lib/rate-limit-core'
import { withinRateLimit } from '@/lib/rate-limit'
import { clientIp, hashIp } from '@/lib/request'

type Guard = { bucket: string; limit: number; windowSeconds: number; failMode: FailMode; botMessage?: string; limitMessage?: string }

/** BotID first, then a per-IP rate limit. Returns a response to send when the request must stop. */
export async function guardRequest(request: Request, guard: Guard): Promise<NextResponse | null> {
  if ((await checkBotId()).isBot) {
    return NextResponse.json({ error: guard.botMessage ?? 'We could not verify this request. Please refresh the page and try again.' }, { status: 403 })
  }
  if (!(await withinRateLimit(`${guard.bucket}:${hashIp(clientIp(request.headers))}`, guard.limit, guard.windowSeconds, guard.failMode))) {
    return NextResponse.json({ error: guard.limitMessage ?? 'Too many attempts. Please wait a few minutes and try again.' }, { status: 429 })
  }
  return null
}
