// Shared by operational scripts so every script resolves the database the same way
// the app does, and refuses to touch production unless --production is passed.
export function resolveTargetDatabase(args: string[]) {
  const override = process.env.SNS_DATABASE_URL
  const production = process.env.DATABASE_URL
  const wantsProduction = args.includes('--production')

  if (wantsProduction) {
    if (!production) throw new Error('DATABASE_URL is not set.')
    return { url: production, label: 'PRODUCTION', host: new URL(production).hostname }
  }
  if (!override) {
    throw new Error('SNS_DATABASE_URL is not set. Refusing to fall back to the production DATABASE_URL without --production.')
  }
  return { url: override, label: 'development branch', host: new URL(override).hostname }
}
