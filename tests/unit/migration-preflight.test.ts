import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { assertMigrationSqlIsAdditive, listMigrationFiles } from '../../scripts/migration-preflight'

const migrationDirectory = join(process.cwd(), 'db', 'migrations')

describe('Migration SQL preflight', () => {
  it('accepts the checked-in additive migration set', () => {
    const files = listMigrationFiles(migrationDirectory)
    assert.deepEqual(files, [
      '0001_baseline.sql',
      '0002_security_and_payments.sql',
      '0003_payment_mode_and_staff_tokens.sql',
      '0004_stripe_refund_tracking.sql',
    ])
    for (const file of files) assert.doesNotThrow(() => assertMigrationSqlIsAdditive(file, readFileSync(join(migrationDirectory, file), 'utf8')))
  })

  it('rejects destructive or in-place schema changes', () => {
    for (const sql of [
      'drop table donations',
      'truncate table donations',
      'delete from donations',
      'alter table donations alter column amount type bigint',
      'alter table donations rename column amount to old_amount',
    ]) assert.throws(() => assertMigrationSqlIsAdditive('unsafe.sql', sql), /destructive SQL/)
  })

  it('ignores destructive words in comments and string literals', () => {
    const safe = `-- DROP TABLE must never run\nupdate donations set status_reason = 'delete from donations' where id = 'sample'`
    assert.doesNotThrow(() => assertMigrationSqlIsAdditive('comment-only.sql', safe))
  })
})
