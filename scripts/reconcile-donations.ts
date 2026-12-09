import { Client } from 'pg'
import Stripe from 'stripe'
import { statusFromCheckoutSession, stripeId } from '../lib/donation-status'
import { resolveTargetDatabase } from './target-database'

// Compares every unsettled donation row with Stripe's record of its Checkout Session.
// Dry run by default: prints a summary with no donor details. Pass --apply to update
// statuses. Rows are only ever updated, never deleted.
const args = process.argv.slice(2)
const apply = args.includes('--apply')

async function main() {
  const secretKey = process.env.STRIPE_SECRET_KEY
  if (!secretKey) throw new Error('STRIPE_SECRET_KEY is not set.')
  const stripe = new Stripe(secretKey)
  const target = resolveTargetDatabase(args)
  console.log(`Target: ${target.label} (${target.host}) · Stripe ${secretKey.startsWith('sk_live') || secretKey.startsWith('rk_live') ? 'LIVE' : 'test'} mode · ${apply ? 'APPLY' : 'dry run'}`)

  const client = new Client({ connectionString: target.url })
  await client.connect()
  try {
    const { rows } = await client.query<{ id: string; stripe_session_id: string | null; amount: number; currency: string; status: string }>(
      `select id, stripe_session_id, amount, currency, status from donations where status in ('pending', 'processing') order by created_at`,
    )
    const summary: Record<string, number> = {}

    for (const row of rows) {
      if (!row.stripe_session_id) {
        summary['no_session (left unchanged)'] = (summary['no_session (left unchanged)'] ?? 0) + 1
        continue
      }
      const session = await stripe.checkout.sessions.retrieve(row.stripe_session_id)
      const derived = statusFromCheckoutSession(session, row)
      const key = `${row.status} -> ${derived.status}`
      summary[key] = (summary[key] ?? 0) + 1
      if (!apply || derived.status === row.status) continue

      const subscriptionId = stripeId(session.subscription)
      const subscriptionStatus = subscriptionId ? (await stripe.subscriptions.retrieve(subscriptionId)).status : null
      await client.query(
        `update donations set status = $2, status_reason = coalesce($3, 'reconciled'), amount_received = case when $2 = 'paid' then $4::int else amount_received end,
           stripe_payment_intent_id = coalesce($5, stripe_payment_intent_id), stripe_customer_id = coalesce($6, stripe_customer_id),
           stripe_subscription_id = coalesce($7, stripe_subscription_id), subscription_status = coalesce($8, subscription_status), updated_at = now()
         where id = $1 and status = $9`,
        [row.id, derived.status, derived.reason, session.amount_total, stripeId(session.payment_intent), stripeId(session.customer), subscriptionId, subscriptionStatus, row.status],
      )
    }

    console.log(`Checked ${rows.length} unsettled donation(s):`)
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
