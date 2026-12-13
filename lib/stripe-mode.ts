// Pure policy for Stripe test/live separation. No server-only import so it can be unit tested.

export type StripeMode = 'live' | 'test'
export type DeploymentEnv = 'production' | 'preview' | 'development'
type Env = Record<string, string | undefined>

export function modeFromKey(key: string | null | undefined): StripeMode | null {
  if (!key) return null
  if (/^(sk|rk|pk)_live_/.test(key)) return 'live'
  if (/^(sk|rk|pk)_test_/.test(key)) return 'test'
  return null
}

export function deploymentEnv(env: Env = process.env): DeploymentEnv {
  if (env.VERCEL_ENV === 'production') return 'production'
  if (env.VERCEL_ENV === 'preview') return 'preview'
  return 'development'
}

/** Production only ever transacts in live mode; every other environment only in test mode. */
export function expectedMode(env: Env = process.env): StripeMode {
  return deploymentEnv(env) === 'production' ? 'live' : 'test'
}

/** Separate signing secrets per mode. The legacy STRIPE_WEBHOOK_SECRET is accepted only outside production. */
export function webhookSecretFor(env: Env = process.env): string | undefined {
  return deploymentEnv(env) === 'production' ? env.STRIPE_WEBHOOK_SECRET_LIVE : env.STRIPE_WEBHOOK_SECRET_TEST || env.STRIPE_WEBHOOK_SECRET
}

export type DonationAvailability = { enabled: true; mode: StripeMode } | { enabled: false; reason: string }

/**
 * Production accepts donations only with a live key, a live webhook secret, and an explicit
 * DONATIONS_ENABLED=true set after the webhook has been verified. Other environments refuse
 * live keys outright, so Preview and Development can never charge a real card.
 */
export function donationAvailability(env: Env = process.env): DonationAvailability {
  const keyMode = modeFromKey(env.STRIPE_SECRET_KEY)
  const expected = expectedMode(env)
  const production = deploymentEnv(env) === 'production'

  if (!keyMode) return { enabled: false, reason: 'stripe_not_configured' }
  if (keyMode !== expected) return { enabled: false, reason: production ? 'live_credentials_missing' : 'live_key_refused_outside_production' }
  if (production) {
    if (!webhookSecretFor(env)) return { enabled: false, reason: 'live_webhook_not_configured' }
    if (env.DONATIONS_ENABLED !== 'true') return { enabled: false, reason: 'donations_not_activated' }
  }
  return { enabled: true, mode: keyMode }
}

/** Counts only live-mode gifts with paid funds remaining after refunds. */
export type RevenueRow = { status: string; livemode: boolean | null; amount: number; amountReceived?: number | null; amountRefunded?: number | null }

export function countsAsRevenue(row: RevenueRow): boolean {
  if (row.livemode !== true || (row.status !== 'paid' && row.status !== 'partially_refunded')) return false
  const gross = row.amountReceived ?? row.amount
  if (row.status === 'partially_refunded' && row.amountRefunded === null) return false
  return gross - (row.amountRefunded ?? 0) > 0
}

export function summarizeRevenue(rows: RevenueRow[]) {
  const revenue = rows.filter(countsAsRevenue)
  return {
    totalCents: revenue.reduce((sum, row) => sum + Math.max((row.amountReceived ?? row.amount) - (row.amountRefunded ?? 0), 0), 0),
    paidCount: revenue.filter((row) => row.status === 'paid').length,
    partiallyRefundedCount: revenue.filter((row) => row.status === 'partially_refunded').length,
    excludedTestCount: rows.filter((row) => row.livemode === false).length,
    unclassifiedCount: rows.filter((row) => row.livemode === null || (row.status === 'partially_refunded' && row.amountRefunded === null)).length,
  }
}
