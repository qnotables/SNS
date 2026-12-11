import { randomUUID } from 'node:crypto'
import { and, eq, notInArray, sql } from 'drizzle-orm'
import { NextResponse } from 'next/server'
import type Stripe from 'stripe'
import { db } from '@/lib/db'
import { donations, stripeEvents } from '@/lib/db/schema'
import { statusFromCheckoutSession, stripeId, terminalStatuses } from '@/lib/donation-status'
import { stripe } from '@/lib/stripe'
import { expectedMode, webhookSecretFor } from '@/lib/stripe-mode'

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

async function handleCheckoutSession(tx: Tx, session: Stripe.Checkout.Session, eventType: string) {
  const donationId = session.metadata?.donationId ?? session.client_reference_id
  if (!donationId) return

  const [stored] = await tx.select().from(donations).where(eq(donations.id, donationId)).limit(1)
  if (!stored) {
    console.warn('Stripe checkout event has no matching donation record', { eventType })
    return
  }

  if (stored.livemode !== null && stored.livemode !== session.livemode) {
    console.warn('Stripe checkout event mode differs from the recorded donation; ignored', { eventType })
    return
  }

  const derived = eventType === 'checkout.session.async_payment_failed'
    ? { status: 'failed' as const, reason: 'async_payment_failed' }
    : statusFromCheckoutSession(session, stored)

  // Stripe does not guarantee event order. Once a gift is paid, a late checkout event
  // (e.g. `completed` with payment_status 'unpaid') must not move it backwards; only a
  // refund, handled by `charge.refunded`, may change a paid row.
  const protectedStatuses = derived.status === 'paid' ? terminalStatuses : [...terminalStatuses, 'paid']

  await tx
    .update(donations)
    .set({
      status: derived.status,
      statusReason: derived.reason,
      amountReceived: derived.status === 'paid' ? session.amount_total : stored.amountReceived,
      stripeSessionId: session.id,
      stripePaymentIntentId: stripeId(session.payment_intent) ?? stored.stripePaymentIntentId,
      stripeCustomerId: stripeId(session.customer) ?? stored.stripeCustomerId,
      stripeSubscriptionId: stripeId(session.subscription) ?? stored.stripeSubscriptionId,
      subscriptionStatus: session.subscription ? (stored.subscriptionStatus ?? 'active') : null,
      livemode: session.livemode,
      updatedAt: new Date(),
    })
    .where(and(eq(donations.id, donationId), notInArray(donations.status, protectedStatuses)))
}

/** Monthly renewals: one row per paid or failed invoice, linked to the original gift. */
async function handleInvoice(tx: Tx, invoice: Stripe.Invoice, paid: boolean) {
  const subscriptionId = stripeId(invoice.parent?.subscription_details?.subscription)
  if (!subscriptionId || !invoice.id) return
  // The first invoice is already represented by the checkout row.
  if (invoice.billing_reason === 'subscription_create') return

  const [origin] = await tx.select().from(donations).where(and(eq(donations.stripeSubscriptionId, subscriptionId), sql`${donations.parentDonationId} is null`)).limit(1)
  if (!origin) {
    console.warn('Invoice event for unknown subscription')
    return
  }

  await tx
    .insert(donations)
    .values({
      id: randomUUID(),
      parentDonationId: origin.id,
      stripeInvoiceId: invoice.id,
      livemode: invoice.livemode,
      stripeCustomerId: origin.stripeCustomerId,
      stripeSubscriptionId: subscriptionId,
      donorName: origin.donorName,
      donorEmail: origin.donorEmail,
      amount: invoice.amount_due,
      amountReceived: paid ? invoice.amount_paid : null,
      currency: invoice.currency,
      donationType: 'monthly',
      program: origin.program,
      status: paid ? 'paid' : 'failed',
      statusReason: paid ? 'subscription_renewal' : 'renewal_payment_failed',
    })
    .onConflictDoUpdate({
      target: donations.stripeInvoiceId,
      set: { status: paid ? 'paid' : 'failed', amountReceived: paid ? invoice.amount_paid : null, updatedAt: new Date() },
    })
}

async function handleSubscription(tx: Tx, subscription: Stripe.Subscription) {
  await tx.update(donations).set({ subscriptionStatus: subscription.status, updatedAt: new Date() }).where(eq(donations.stripeSubscriptionId, subscription.id))
}

async function handleRefund(tx: Tx, charge: Stripe.Charge) {
  const paymentIntentId = stripeId(charge.payment_intent)
  if (!paymentIntentId || charge.amount_refunded <= 0) return
  await tx
    .update(donations)
    .set({ status: charge.refunded ? 'refunded' : 'partially_refunded', statusReason: 'refunded_in_stripe', updatedAt: new Date() })
    .where(eq(donations.stripePaymentIntentId, paymentIntentId))
}

export async function POST(request: Request) {
  const signature = request.headers.get('stripe-signature')
  if (!signature) return NextResponse.json({ error: 'Missing signature' }, { status: 400 })

  // Each environment holds only the signing secret for its own mode (live in production,
  // test elsewhere), so an event signed for the other mode fails verification outright.
  const webhookSecret = webhookSecretFor()
  if (!webhookSecret) return NextResponse.json({ error: 'Webhook is not configured' }, { status: 500 })

  const payload = await request.text()
  let event: Stripe.Event
  try {
    event = stripe.webhooks.constructEvent(payload, signature, webhookSecret)
  } catch {
    console.warn('Stripe webhook signature verification failed')
    return NextResponse.json({ error: 'Invalid signature' }, { status: 400 })
  }

  if (event.livemode !== (expectedMode() === 'live')) {
    console.warn('Stripe webhook mode mismatch; event rejected', { type: event.type, livemode: event.livemode })
    return NextResponse.json({ error: 'Event mode does not match this environment' }, { status: 400 })
  }

  // The event ID is recorded in the same transaction as its effects, so a retried
  // or duplicated delivery is skipped, and a failed one is retried by Stripe.
  await db.transaction(async (tx) => {
    const inserted = await tx.insert(stripeEvents).values({ id: event.id, type: event.type }).onConflictDoNothing().returning({ id: stripeEvents.id })
    if (!inserted.length) return

    switch (event.type) {
      case 'checkout.session.completed':
      case 'checkout.session.async_payment_succeeded':
      case 'checkout.session.async_payment_failed':
      case 'checkout.session.expired':
        await handleCheckoutSession(tx, event.data.object, event.type)
        break
      case 'invoice.paid':
        await handleInvoice(tx, event.data.object, true)
        break
      case 'invoice.payment_failed':
        await handleInvoice(tx, event.data.object, false)
        break
      case 'customer.subscription.updated':
      case 'customer.subscription.deleted':
        await handleSubscription(tx, event.data.object)
        break
      case 'charge.refunded':
        await handleRefund(tx, event.data.object)
        break
    }
  })

  return NextResponse.json({ received: true })
}
