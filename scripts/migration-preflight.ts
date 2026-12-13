import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Client } from 'pg'

const BASELINE = '0001_baseline.sql'
const SECURITY = '0002_security_and_payments.sql'
const PAYMENT_MODE = '0003_payment_mode_and_staff_tokens.sql'
const REFUNDS = '0004_stripe_refund_tracking.sql'

type TableDefinition = {
  migration: string
  columns: Record<string, string>
}

type ColumnRow = { table_name: string; column_name: string; data_type: string }
type IndexRow = { is_unique: boolean; covers_all_rows: boolean; columns: string[] }

type MigrationPreflightOptions = {
  directory: string
  migrationFiles: string[]
  applied: Set<string>
  pending: string[]
}

const tableDefinitions: Record<string, TableDefinition> = {
  user: { migration: BASELINE, columns: { id: 'text', name: 'text', email: 'text', emailVerified: 'boolean', createdAt: 'timestamp with time zone', updatedAt: 'timestamp with time zone' } },
  session: { migration: BASELINE, columns: { id: 'text', expiresAt: 'timestamp with time zone', token: 'text', userId: 'text' } },
  account: { migration: BASELINE, columns: { id: 'text', accountId: 'text', providerId: 'text', userId: 'text' } },
  verification: { migration: BASELINE, columns: { id: 'text', identifier: 'text', value: 'text', expiresAt: 'timestamp with time zone' } },
  donations: { migration: BASELINE, columns: { id: 'text', stripe_session_id: 'text', amount: 'integer', currency: 'text', donation_type: 'text', status: 'text' } },
  inquiries: { migration: BASELINE, columns: { id: 'text', inquiry_type: 'text', message: 'text' } },
  inquiry_replies: { migration: BASELINE, columns: { id: 'text', inquiry_id: 'text', recipient_email: 'text', subject: 'text', message: 'text', status: 'text', sent_at: 'timestamp with time zone' } },
  inquiry_notes: { migration: BASELINE, columns: { id: 'text', inquiry_id: 'text', note: 'text', created_at: 'timestamp with time zone' } },
  outbound_emails: { migration: BASELINE, columns: { id: 'text', from_email: 'text', to_emails: 'text', subject: 'text', status: 'text', sent_at: 'timestamp with time zone' } },
  received_emails: { migration: BASELINE, columns: { id: 'text', resend_id: 'text', from_email: 'text', to_emails: 'text', subject: 'text', received_at: 'timestamp with time zone' } },
  staff_members: { migration: SECURITY, columns: { email: 'text', role: 'text', created_at: 'timestamp with time zone' } },
  audit_log: { migration: SECURITY, columns: { id: 'text', action: 'text', created_at: 'timestamp with time zone' } },
  stripe_events: { migration: SECURITY, columns: { id: 'text', type: 'text', received_at: 'timestamp with time zone' } },
  rate_limits: { migration: SECURITY, columns: { key: 'text', count: 'integer', window_start: 'timestamp with time zone' } },
  rateLimit: { migration: SECURITY, columns: { id: 'text', key: 'text', count: 'integer', lastRequest: 'bigint' } },
  staff_tokens: { migration: PAYMENT_MODE, columns: { id: 'text', purpose: 'text', email: 'text', token_hash: 'text', expires_at: 'timestamp with time zone' } },
  mail_outbox: { migration: PAYMENT_MODE, columns: { id: 'text', to_email: 'text', subject: 'text', text_body: 'text', purpose: 'text' } },
  stripe_refunds: { migration: REFUNDS, columns: { charge_id: 'text', donation_id: 'text', payment_intent_id: 'text', amount: 'integer', amount_refunded: 'integer', livemode: 'boolean' } },
}

const addedColumnTypes = [
  { table: 'inquiries', column: 'deleted_at', type: 'timestamp with time zone', migration: SECURITY },
  { table: 'inquiries', column: 'deleted_by', type: 'text', migration: SECURITY },
  { table: 'donations', column: 'stripe_invoice_id', type: 'text', migration: SECURITY },
  { table: 'donations', column: 'subscription_status', type: 'text', migration: SECURITY },
  { table: 'donations', column: 'amount_received', type: 'integer', migration: SECURITY },
  { table: 'donations', column: 'status_reason', type: 'text', migration: SECURITY },
  { table: 'donations', column: 'parent_donation_id', type: 'text', migration: SECURITY },
  { table: 'donations', column: 'livemode', type: 'boolean', migration: PAYMENT_MODE },
  { table: 'donations', column: 'amount_refunded', type: 'integer', migration: REFUNDS },
]

export function listMigrationFiles(directory: string) {
  return readdirSync(directory).filter((file) => file.endsWith('.sql')).sort()
}

export function assertMigrationSqlIsAdditive(file: string, source: string) {
  const uncommented = source.replace(/--[^\r\n]*/g, ' ').replace(/\/\*[\s\S]*?\*\//g, ' ')
  const withoutStrings = uncommented.replace(/'(?:''|[^'])*'/g, "''")
  if (/\b(?:DROP\b|TRUNCATE\b|DELETE\s+FROM\b|ALTER\s+TABLE\b[^;]*\b(?:ALTER\s+COLUMN|RENAME)\b)/i.test(withoutStrings)) {
    throw new Error(`Migration preflight failed: ${file} contains destructive SQL.`)
  }
}

export async function preflightMigrations(
  client: Client,
  { directory, migrationFiles, applied, pending }: MigrationPreflightOptions,
) {
  const knownFiles = new Set(migrationFiles)
  const requiredFiles = [BASELINE, SECURITY, PAYMENT_MODE, REFUNDS]
  const missingFiles = requiredFiles.filter((file) => !knownFiles.has(file))
  if (missingFiles.length) throw new Error(`Migration preflight failed: required migration files are missing: ${missingFiles.join(', ')}.`)
  const unknownApplied = [...applied].filter((file) => !knownFiles.has(file))
  if (unknownApplied.length) {
    throw new Error(`Migration preflight failed: the ledger contains unknown migration files: ${unknownApplied.join(', ')}.`)
  }

  for (const file of migrationFiles) assertMigrationSqlIsAdditive(file, readFileSync(join(directory, file), 'utf8'))
  const checks = ['all tracked migration files pass the destructive-SQL guard']
  const pendingSet = new Set(pending)
  const tableNames = Object.keys(tableDefinitions)
  const result = await client.query<ColumnRow>(
    `select table_name, column_name, data_type
       from information_schema.columns
      where table_schema = 'public' and table_name = any($1)`,
    [tableNames],
  )
  const columns = new Map<string, Map<string, string>>()
  for (const row of result.rows) {
    const tableColumns = columns.get(row.table_name) ?? new Map<string, string>()
    tableColumns.set(row.column_name, row.data_type)
    columns.set(row.table_name, tableColumns)
  }

  for (const [table, definition] of Object.entries(tableDefinitions)) {
    const tableColumns = columns.get(table)
    if (!tableColumns) {
      if (pendingSet.has(definition.migration)) continue
      if (applied.has(definition.migration)) {
        throw new Error(`Migration preflight failed: ${table} is missing although ${definition.migration} is recorded as applied.`)
      }
      continue
    }
    for (const [column, expectedType] of Object.entries(definition.columns)) {
      const actualType = tableColumns.get(column)
      if (!actualType) {
        throw new Error(`Migration preflight failed: existing ${table} table is missing required column ${column}.`)
      }
      if (actualType !== expectedType) {
        throw new Error(`Migration preflight failed: ${table}.${column} has type ${actualType}; expected ${expectedType}.`)
      }
    }
  }
  checks.push('existing baseline and migration-created tables have compatible columns')

  for (const added of addedColumnTypes) {
    const actualType = columns.get(added.table)?.get(added.column)
    if (!actualType) {
      if (!pendingSet.has(added.migration) && applied.has(added.migration)) {
        throw new Error(`Migration preflight failed: ${added.migration} is recorded as applied but ${added.table}.${added.column} is missing.`)
      }
      continue
    }
    if (actualType !== added.type) {
      throw new Error(`Migration preflight failed: ${added.table}.${added.column} has type ${actualType}; expected ${added.type}.`)
    }
  }
  checks.push('migration-added columns are absent only when their migration is pending')

  const invoiceIdType = columns.get('donations')?.get('stripe_invoice_id')
  if (invoiceIdType) {
    const duplicateRows = await client.query<{ count: number }>(
      `select count(*)::int as count from (
         select stripe_invoice_id from donations
          where stripe_invoice_id is not null
          group by stripe_invoice_id having count(*) > 1
       ) duplicate_invoice_ids`,
    )
    const duplicateCount = duplicateRows.rows[0]?.count ?? 0
    if (duplicateCount > 0) {
      throw new Error(`Migration preflight failed: ${duplicateCount} duplicate non-null stripe_invoice_id value(s) prevent the 0002 unique index.`)
    }
    checks.push('donation invoice IDs have no duplicate non-null values')
  }

  if (applied.has(SECURITY)) await assertIndex(client, 'donations_stripe_invoice_id_key', ['stripe_invoice_id'], true)
  if (applied.has(REFUNDS)) await assertIndex(client, 'stripe_refunds_payment_intent_idx', ['payment_intent_id', 'livemode'], false)
  if (pendingSet.has(SECURITY) && invoiceIdType) await assertIndexIfPresent(client, 'donations_stripe_invoice_id_key', ['stripe_invoice_id'], true)
  if (pendingSet.has(REFUNDS) && columns.has('stripe_refunds')) await assertIndexIfPresent(client, 'stripe_refunds_payment_intent_idx', ['payment_intent_id', 'livemode'], false)
  checks.push('existing migration indexes have the expected uniqueness and columns')
  return checks
}

async function assertIndex(client: Client, name: string, columns: string[], isUnique: boolean) {
  const index = await getIndex(client, name)
  if (!index || index.is_unique !== isUnique || !index.covers_all_rows || index.columns.join(',') !== columns.join(',')) {
    throw new Error(`Migration preflight failed: ${name} is missing or does not match its expected index definition.`)
  }
}

async function assertIndexIfPresent(client: Client, name: string, columns: string[], isUnique: boolean) {
  const index = await getIndex(client, name)
  if (index && (index.is_unique !== isUnique || !index.covers_all_rows || index.columns.join(',') !== columns.join(','))) {
    throw new Error(`Migration preflight failed: existing ${name} conflicts with the migration's expected index definition.`)
  }
}

async function getIndex(client: Client, name: string) {
  const result = await client.query<IndexRow>(
    `select i.indisunique as is_unique,
            i.indpred is null as covers_all_rows,
            array(
              select a.attname::text
                from unnest(i.indkey) with ordinality as key_column(attnum, position)
                join pg_attribute a on a.attrelid = i.indrelid and a.attnum = key_column.attnum
               where key_column.position <= i.indnkeyatts
               order by key_column.position
            ) as columns
       from pg_class index_class
       join pg_namespace index_schema on index_schema.oid = index_class.relnamespace
       join pg_index i on i.indexrelid = index_class.oid
      where index_schema.nspname = 'public' and index_class.relname = $1
      limit 1`,
    [name],
  )
  return result.rows[0] ?? null
}
