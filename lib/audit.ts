import 'server-only'

import { randomUUID } from 'node:crypto'
import { headers } from 'next/headers'
import { db } from '@/lib/db'
import { auditLog } from '@/lib/db/schema'
import { clientIp, hashIp } from '@/lib/request'
import type { Staff } from '@/lib/authz'

type AuditInput = {
  action: string
  targetType?: string
  targetId?: string
  /** Never put veteran or donor PII here; record identifiers and counts only. */
  metadata?: Record<string, string | number | boolean | null>
}

export async function recordAudit(actor: Pick<Staff, 'userId' | 'email'> | null, input: AuditInput) {
  const requestHeaders = await headers()
  await db.insert(auditLog).values({
    id: randomUUID(),
    actorUserId: actor?.userId ?? null,
    actorEmail: actor?.email ?? 'system',
    action: input.action,
    targetType: input.targetType ?? null,
    targetId: input.targetId ?? null,
    metadata: input.metadata ?? null,
    ipHash: hashIp(clientIp(requestHeaders)),
  })
}
