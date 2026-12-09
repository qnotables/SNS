import { Client } from 'pg'
import { resolveTargetDatabase } from './target-database'

const roles = ['owner', 'case_manager', 'finance', 'editor'] as const
const args = process.argv.slice(2)
const positional = args.filter((arg) => !arg.startsWith('--'))
const [emailArg, roleArg] = positional
const revoke = args.includes('--revoke')

async function main() {
  const email = emailArg?.trim().toLowerCase()
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Usage: pnpm staff:grant <email> <role> [--revoke] [--production]')
  if (!revoke && !roles.includes(roleArg as (typeof roles)[number])) throw new Error(`Role must be one of: ${roles.join(', ')}`)

  const target = resolveTargetDatabase(args)
  const client = new Client({ connectionString: target.url })
  await client.connect()
  try {
    if (revoke) {
      const result = await client.query('update staff_members set revoked_at = now() where email = $1 and revoked_at is null', [email])
      console.log(`${target.label}: revoked ${result.rowCount} staff record(s).`)
    } else {
      await client.query(
        `insert into staff_members (email, role, invited_by) values ($1, $2, 'cli')
         on conflict (email) do update set role = excluded.role, revoked_at = null`,
        [email, roleArg],
      )
      console.log(`${target.label}: granted ${roleArg}. The person can now create an account at /sign-up with this email.`)
    }
    await client.query(
      `insert into audit_log (id, actor_email, action, target_type, target_id, metadata) values (gen_random_uuid()::text, 'cli', $1, 'staff', $2, $3)`,
      [revoke ? 'staff.revoke' : 'staff.grant', email, JSON.stringify(revoke ? {} : { role: roleArg })],
    )
  } finally {
    await client.end()
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
