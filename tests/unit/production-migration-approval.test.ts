import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { assertProductionMigrationApproval, parsePendingMigrations } from '../../scripts/production-migration-approval'

const expectedMigrations = ['0002_security_and_payments.sql', '0004_stripe_refund_tracking.sql']

describe('Vercel production migration approval', () => {
  it('extracts only pending migration filenames from the read-only preflight output', () => {
    const output = [
      'Target: PRODUCTION (db.example.test) [dry run, read-only]',
      'Preflight passed: schema is compatible',
      'Would apply 0002_security_and_payments.sql',
      'Would apply 0004_stripe_refund_tracking.sql',
    ].join('\n')
    assert.deepEqual(parsePendingMigrations(output), expectedMigrations)
    assert.deepEqual(parsePendingMigrations('No pending migrations.\n'), [])
  })

  it('accepts only the exact pending migration set', () => {
    assert.doesNotThrow(() => assertProductionMigrationApproval(expectedMigrations, '0004_stripe_refund_tracking.sql, 0002_security_and_payments.sql'))
    assert.throws(() => assertProductionMigrationApproval(expectedMigrations, undefined), /PRODUCTION_MIGRATION_APPROVAL/)
    assert.throws(() => assertProductionMigrationApproval(expectedMigrations, '0002_security_and_payments.sql'), /No migration was applied/)
    assert.throws(() => assertProductionMigrationApproval(expectedMigrations, '0002_security_and_payments.sql,0004_stripe_refund_tracking.sql,0005_future.sql'), /No migration was applied/)
    assert.throws(() => assertProductionMigrationApproval(expectedMigrations, '0002_security_and_payments.sql,0002_security_and_payments.sql,0004_stripe_refund_tracking.sql'), /No migration was applied/)
  })

  it('does not require approval when there are no pending migrations', () => {
    assert.doesNotThrow(() => assertProductionMigrationApproval([], undefined))
  })
})
