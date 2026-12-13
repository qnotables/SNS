// Migration scripts use the production owner URL; data scripts prefer the production
// DML app URL when configured. Production is never selected without --production.
// Connection strings are never printed; only the hostname is shown.
import type { RuntimeEnvironment } from '../lib/runtime-config'

type TargetDatabaseOptions = { purpose?: 'migrate' | 'data'; env?: RuntimeEnvironment }

export function resolveTargetDatabase(args: string[], { purpose = 'data', env = process.env }: TargetDatabaseOptions = {}) {
  const productionOwner = env.DATABASE_URL
  const wantsProduction = args.includes('--production')

  if (wantsProduction) {
    const url = purpose === 'migrate' ? productionOwner : env.SNS_DATABASE_URL || productionOwner
    const requiredVariable = purpose === 'migrate' || !env.SNS_DATABASE_URL ? 'DATABASE_URL' : 'SNS_DATABASE_URL'
    if (!url) throw new Error(`${requiredVariable} is not set.`)
    return { url, label: 'PRODUCTION', host: new URL(url).hostname, isProduction: true }
  }

  // Schema changes on the dev branch run as its schema owner; data scripts use the app role.
  const nonProduction = purpose === 'migrate' ? env.SNS_MIGRATION_DATABASE_URL || env.SNS_DATABASE_URL : env.SNS_DATABASE_URL
  if (!nonProduction) {
    throw new Error('SNS_DATABASE_URL is not set. Refusing to fall back to production credentials without --production.')
  }
  const host = new URL(nonProduction).hostname
  if (productionOwner && host === new URL(productionOwner).hostname) {
    throw new Error('The non-production database URL points at the production host. Refusing to continue.')
  }
  return { url: nonProduction, label: 'development branch', host, isProduction: false }
}
