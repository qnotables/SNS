import { NextResponse } from 'next/server'

export function denied(status: 401 | 403) {
  return NextResponse.json({ error: status === 401 ? 'Sign in required.' : 'You do not have permission for this action.' }, { status })
}

export async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await request.json()
    return body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : null
  } catch {
    return null
  }
}
