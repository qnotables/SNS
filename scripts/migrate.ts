import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Client } from 'pg'
import { listMigrationFiles, preflightMigrations } from './migration-preflight'
import { assertProductionMigrationApproval } from './production-migration-approval'
import { resolveTargetDatabase } from './target-database'

const args = process.argv.slice(2)
const dryRun = args.includes('--dry-run')
const directory = join(process.cwd(), 'db', 'migrations')

async function appliedMigrations(client: Client): Promise<Set<string>> {
  // Dry runs must be strictly read-only, so check for the tracking table instead of creating it.
  const exists = await client.query(`select to_regclass('public.schema_migrations') is not null as present`)
  if (!exists.rows[0].present) return new Set()
  return new Set((await client.query<{ name: string }>('select name from schema_migrations')).rows.map((row) => row.name))
}

async function main() {
  const target = resolveTargetDatabase(args, { purpose: 'migrate' })
  if (target.isProduction && !dryRun && !process.env.PRODUCTION_MIGRATION_APPROVAL?.trim()) {
    throw new Error('Production migration apply is blocked. Use a Vercel Production build with an explicit PRODUCTION_MIGRATION_APPROVAL allowlist.')
  }
  console.log(`Target: ${target.label} (${target.host})${dryRun ? ' [dry run, read-only]' : ''}`)

  const client = new Client({ connectionString: target.url })
  await client.connect()
  try {
    if (dryRun) await client.query('set default_transaction_read_only = on')
    const migrationFiles = listMigrationFiles(directory)
    const applied = await appliedMigrations(client)
    const pending = migrationFiles.filter((file) => !applied.has(file))
    const preflightChecks = await preflightMigrations(client, { directory, migrationFiles, applied, pending })
    for (const check of preflightChecks) console.log(`Preflight passed: ${check}`)

    if (!pending.length) {
      console.log('No pending migrations.')
      return
    }
    if (target.isProduction && !dryRun) {
      assertProductionMigrationApproval(pending, process.env.PRODUCTION_MIGRATION_APPROVAL)
    }
    if (dryRun) {
      for (const file of pending) console.log(`Would apply ${file}`)
      return
    }

    await client.query('create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())')
    for (const file of pending) {
      const sql = readFileSync(join(directory, file), 'utf8')
      await client.query('begin')
      try {
        await client.query(sql)
        await client.query('insert into schema_migrations (name) values ($1)', [file])
        await client.query('commit')
        console.log(`Applied ${file}`)
      } catch (error) {
        await client.query('rollback')
        throw error
      }
    }
  } finally {
    await client.end()
  }
}

main().catch((error) => {
  console.error('Migration failed:', error instanceof Error ? error.message : error)
  process.exit(1)
})
