import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Client } from 'pg'
import { resolveTargetDatabase } from './target-database'

const args = process.argv.slice(2)
const dryRun = args.includes('--dry-run')
const directory = join(process.cwd(), 'db', 'migrations')

async function main() {
  const target = resolveTargetDatabase(args)
  console.log(`Target: ${target.label} (${target.host})${dryRun ? ' [dry run]' : ''}`)

  const client = new Client({ connectionString: target.url })
  await client.connect()
  try {
    await client.query('create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())')
    const applied = new Set((await client.query<{ name: string }>('select name from schema_migrations')).rows.map((row) => row.name))
    const pending = readdirSync(directory).filter((file) => file.endsWith('.sql')).sort().filter((file) => !applied.has(file))

    if (!pending.length) {
      console.log('No pending migrations.')
      return
    }

    for (const file of pending) {
      if (dryRun) {
        console.log(`Would apply ${file}`)
        continue
      }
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
