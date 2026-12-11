import { Client } from 'pg'
import Stripe from 'stripe'
import { statusFromCheckoutSession, stripeId } from '../lib/donation-status'
import { modeFromKey } from '../lib/stripe-mode'
import { resolveTargetDatabase } from './target-database'

// Compares every unsettled donation row with Stripe's record of its Checkout Session.
// Dry run by default: prints a summary with no donor details. Pass --apply to update
// statuses. Rows are only ever updated, never deleted.
//
// Mode consistency: each row is classified from Stripe's own `livemode` flag. A row whose
// recorded mode disagrees with Stripe, or whose session mode differs from the key in use,
// is skipped and reported. Reconciling production with a test key requires
// --allow-test-mode, and every row it touches is classified as test (never revenue).
const args = process.argv.slice(2)
const apply = args.includes('--apply')
const allowTestMode = args.includes('--allow-test-mode')

async function main() {
  const secretKey = process.env.STRIPE_SECRET_KEY
  const keyMode = modeFromKey(secretKey)
  if (!secretKey || !keyMode) throw new Error('STRIPE_SECRET_KEY is missing or not a recognized Stripe key.')
  const target = resolveTargetDatabase(args)

  if (target.isProduction && keyMode === 'test' && !allowTestMode) {
    throw new Error('Production target with a TEST Stripe key. Re-run with --allow-test-mode to classify these rows as test transactions.')
  }
  if (!target.isProduction && keyMode === 'live') throw new Error('Refusing to reconcile a non-production database with a LIVE Stripe key.')

  const stripe = new Stripe(secretKey)
  console.log(`Target: ${target.label} (${target.host}) · Stripe ${keyMode.toUpperCase()} mode · ${apply ? 'APPLY' : 'dry run'}`)

  const client = new Client({ connectionString: target.url })
  await client.connect()
  try {
    const { rows } = await client.query<{ id: string; stripe_session_id: string | null; amount: number; currency: string; status: string; livemode: boolean | null }>(
      `select id, stripe_session_id, amount, currency, status, livemode from donations where status in ('pending', 'processing') or livemode is null order by created_at`,
    )
    const summary: Record<string, number> = {}
    const bump = (key: string) => { summary[key] = (summary[key] ?? 0) + 1 }

    for (const row of rows) {
      if (!row.stripe_session_id) { bump('no_session (unchanged)'); continue }
      const sessionMode = row.stripe_session_id.startsWith('cs_live_') ? 'live' : 'test'
      if (sessionMode !== keyMode) { bump(`${sessionMode}_session_with_${keyMode}_key (skipped)`); continue }

      const session = await stripe.checkout.sessions.retrieve(row.stripe_session_id)
      if (row.livemode !== null && row.livemode !== session.livemode) { bump('mode_conflict (skipped)'); continue }

      const derived = statusFromCheckoutSession(session, row)
      bump(`${session.livemode ? 'live' : 'test'}: ${row.status} -> ${derived.status}`)
      if (!apply) continue

      const subscriptionId = stripeId(session.subscription)
      const subscriptionStatus = subscriptionId ? (await stripe.subscriptions.retrieve(subscriptionId)).status : null
      await client.query(
        `update donations set status = $2, status_reason = coalesce($3, 'reconciled'), amount_received = case when $2 = 'paid' then $4::int else amount_received end,
           stripe_payment_intent_id = coalesce($5, stripe_payment_intent_id), stripe_customer_id = coalesce($6, stripe_customer_id),
           stripe_subscription_id = coalesce($7, stripe_subscription_id), subscription_status = coalesce($8, subscription_status),
           livemode = $10, updated_at = now()
         where id = $1 and status = $9`,
        [row.id, derived.status, derived.reason, session.amount_total, stripeId(session.payment_intent), stripeId(session.customer), subscriptionId, subscriptionStatus, row.status, session.livemode],
      )
    }

    console.log(`Checked ${rows.length} donation record(s):`)
    for (const [transition, count] of Object.entries(summary)) console.log(`  ${transition}: ${count}`)
    if (!apply) console.log('No changes written. Re-run with --apply to update statuses.')
  } finally {
    await client.end()
  }
}

main().catch((error) => {
  console.error('Reconciliation failed:', error instanceof Error ? error.message : error)
  process.exit(1)
})
