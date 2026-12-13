import type Stripe from 'stripe'

export type DonationStatus = 'pending' | 'processing' | 'paid' | 'failed' | 'canceled' | 'refunded' | 'partially_refunded' | 'review'

/** Statuses that a late or replayed checkout event must never overwrite. */
export const terminalStatuses: DonationStatus[] = ['refunded', 'partially_refunded']

type StoredDonation = { amount: number; currency: string }

/**
 * Derives a donation's status from a Stripe Checkout Session. A donation is only
 * `paid` when Stripe says so AND the amount and currency match what we recorded
 * server-side before checkout began.
 */
export function statusFromCheckoutSession(session: Stripe.Checkout.Session, stored: StoredDonation): { status: DonationStatus; reason: string | null } {
  if (session.status === 'expired') return { status: 'canceled', reason: 'checkout_expired' }
  if (session.status !== 'complete') return { status: 'pending', reason: null }

  if (session.amount_total !== stored.amount || session.currency?.toLowerCase() !== stored.currency.toLowerCase()) {
    return { status: 'review', reason: 'amount_or_currency_mismatch' }
  }
  if (session.payment_status === 'paid' || session.payment_status === 'no_payment_required') return { status: 'paid', reason: null }
  return { status: 'processing', reason: 'awaiting_async_payment' }
}

export function stripeId(value: string | { id: string } | null | undefined): string | null {
  if (!value) return null
  return typeof value === 'string' ? value : value.id
}
