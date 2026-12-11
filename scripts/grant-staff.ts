import { randomUUID } from 'node:crypto'
import { Client } from 'pg'
import { generateToken, hashToken, tokenLifetimes } from '../lib/token-crypto'
import { resolveTargetDatabase } from './target-database'

// Usage:
//   pnpm staff:grant <email> <role> [--production] [--base-url=https://…]   invite or change role
//   pnpm staff:grant <email> --revoke [--production]                          revoke access
//   pnpm staff:grant <email> --mark-verified --confirm [--production]         break-glass (see docs)
//
// Invitations are emailed through Resend in production and written to the mail_outbox
// table elsewhere. The raw token is never printed or stored; only its SHA-256 hash is.
const roles = ['owner', 'case_manager', 'finance', 'editor'] as const
const args = process.argv.slice(2)
const positional = args.filter((arg) => !arg.startsWith('--'))
const flag = (name: string) => args.includes(`--${name}`)
const option = (name: string) => args.find((arg) => arg.startsWith(`--${name}=`))?.split('=').slice(1).join('=')
const [emailArg, roleArg] = positional

async function deliverInvite(client: Client, production: boolean, email: string, link: string, expiresAt: Date) {
  const subject = 'Your Shepherds Not Sheep staff invitation'
  const text = `You have been invited to the Shepherds Not Sheep staff dashboard.\n\nCreate your account here:\n${link}\n\nThis link works once and expires at ${expiresAt.toUTCString()}. If you were not expecting it, you can ignore this message.`
  if (!production) {
    await client.query(`insert into mail_outbox (id, to_email, subject, text_body, purpose) values ($1, $2, $3, $4, 'staff-invite')`, [randomUUID(), email, subject, text])
    return 'mail_outbox (not emailed)'
  }
  const apiKey = process.env.RESEND_API_KEY
  const domain = process.env.RESEND_EMAIL_DOMAIN
  if (!apiKey || !domain) throw new Error('RESEND_API_KEY and RESEND_EMAIL_DOMAIN are required to send production invitations.')
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': `staff-invite/${randomUUID()}` },
    body: JSON.stringify({ from: `Shepherds Not Sheep <notifications@${domain}>`, to: [email], subject, text }),
  })
  if (!response.ok) throw new Error(`Resend rejected the invitation email (HTTP ${response.status}).`)
  return 'Resend'
}

async function main() {
  const email = emailArg?.trim().toLowerCase()
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Usage: pnpm staff:grant <email> <role> [--revoke] [--production]')

  const target = resolveTargetDatabase(args)
  const client = new Client({ connectionString: target.url })
  await client.connect()
  const audit = (action: string, metadata: Record<string, string> = {}) =>
    client.query(`insert into audit_log (id, actor_email, action, target_type, target_id, metadata) values ($1, 'cli', $2, 'staff', $3, $4)`, [randomUUID(), action, email, JSON.stringify(metadata)])

  try {
    if (flag('revoke')) {
      const result = await client.query('update staff_members set revoked_at = now() where email = $1 and revoked_at is null', [email])
      await client.query(`update staff_tokens set expires_at = now() where email = $1 and used_at is null and expires_at > now()`, [email])
      await audit('staff.revoke')
      console.log(`${target.label}: revoked ${result.rowCount} staff record(s) and cancelled pending links.`)
      return
    }

    if (flag('mark-verified')) {
      if (!flag('confirm')) throw new Error('Break-glass verification requires --confirm. Use only after confirming identity out of band (see docs/OPERATIONS.md).')
      const result = await client.query(`update "user" set "emailVerified" = true, "updatedAt" = now() where lower(email) = $1`, [email])
      await audit('staff.verify.break_glass')
      console.log(`${target.label}: marked ${result.rowCount} account(s) as verified. This action is recorded in the audit log.`)
      return
    }

    if (!roles.includes(roleArg as (typeof roles)[number])) throw new Error(`Role must be one of: ${roles.join(', ')}`)
    const isBootstrapOwner = email === process.env.ADMIN_EMAIL?.trim().toLowerCase()
    if (!isBootstrapOwner) {
      await client.query(
        `insert into staff_members (email, role, invited_by) values ($1, $2, 'cli') on conflict (email) do update set role = excluded.role, revoked_at = null`,
        [email, roleArg],
      )
    }

    const existing = await client.query(`select 1 from "user" where lower(email) = $1`, [email])
    if (existing.rowCount) {
      await audit('staff.role.set', { role: roleArg })
      console.log(`${target.label}: ${email} already has an account; role set to ${roleArg}. No invitation needed.`)
      return
    }

    const token = generateToken()
    const expiresAt = new Date(Date.now() + tokenLifetimes.invite * 60_000)
    await client.query(`update staff_tokens set expires_at = now() where email = $1 and purpose = 'invite' and used_at is null and expires_at > now()`, [email])
    await client.query(
      `insert into staff_tokens (id, purpose, email, role, token_hash, expires_at, created_by) values ($1, 'invite', $2, $3, $4, $5, 'cli')`,
      [randomUUID(), email, roleArg, hashToken(token), expiresAt],
    )
    const baseUrl = target.isProduction ? 'https://www.shepherdsnotsheep.org' : option('base-url') || process.env.V0_RUNTIME_URL || 'http://localhost:3000'
    const channel = await deliverInvite(client, target.isProduction, email, `${baseUrl}/staff/accept?token=${token}`, expiresAt)
    await audit('staff.invite', { role: roleArg })
    console.log(`${target.label}: invited ${email} as ${roleArg} via ${channel}. Link expires ${expiresAt.toISOString()}.`)
  } finally {
    await client.end()
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
