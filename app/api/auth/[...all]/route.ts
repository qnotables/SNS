import { checkBotId } from 'botid/server'
import { toNextJsHandler } from 'better-auth/next-js'
import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'

const handler = toNextJsHandler(auth)
const botProtectedPaths = ['/api/auth/sign-in/email', '/api/auth/sign-up/email']

export const GET = handler.GET

// Credential endpoints get BotID in addition to Better Auth's own database-backed rate limit.
export async function POST(request: Request) {
  if (botProtectedPaths.includes(new URL(request.url).pathname) && (await checkBotId()).isBot) {
    return NextResponse.json({ message: 'We could not verify this request. Please refresh the page and try again.' }, { status: 403 })
  }
  return handler.POST(request)
}
