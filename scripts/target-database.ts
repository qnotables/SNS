// Shared by operational scripts so every script resolves the database the same way
// the app does, and refuses to touch production unless --production is passed.
// Connection strings are never printed; only the hostname is shown.
export function resolveTargetDatabase(args: string[], { purpose }: { purpose: 'migrate' | 'data' } = { purpose: 'data' }) {
  const production = process.env.DATABASE_URL
  const wantsProduction = args.includes('--production')

  if (wantsProduction) {
    if (!production) throw new Error('DATABASE_URL is not set.')
    return { url: production, label: 'PRODUCTION', host: new URL(production).hostname, isProduction: true }
  }

  // Schema changes on the dev branch run as its schema owner; data scripts use the app role.
  const nonProduction = purpose === 'migrate' ? process.env.SNS_MIGRATION_DATABASE_URL || process.env.SNS_DATABASE_URL : process.env.SNS_DATABASE_URL
  if (!nonProduction) {
    throw new Error('SNS_DATABASE_URL is not set. Refusing to fall back to the production DATABASE_URL without --production.')
  }
  const host = new URL(nonProduction).hostname
  if (production && host === new URL(production).hostname) {
    throw new Error('The non-production database URL points at the production host. Refusing to continue.')
  }
  return { url: nonProduction, label: 'development branch', host, isProduction: false }
}
