import { randomUUID } from 'node:crypto'
import { and, eq, isNull, notInArray, or, sql } from 'drizzle-orm'
import { NextResponse } from 'next/server'
import type Stripe from 'stripe'
import { db } from '@/lib/db'
import { donations, stripeEvents, stripeRefunds } from '@/lib/db/schema'
import { statusFromCheckoutSession, stripeId, terminalStatuses } from '@/lib/donation-status'
import { stripe } from '@/lib/stripe'
import { expectedMode, webhookSecretFor } from '@/lib/stripe-mode'

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]
type DonationRefundRow = Pick<typeof donations.$inferSelect, 'id' | 'amount' | 'amountReceived' | 'amountRefunded' | 'livemode' | 'stripePaymentIntentId' | 'stripeInvoiceId'>

async function paymentIntentFromInvoice(invoiceId: string, invoice?: Stripe.Invoice | null): Promise<string | null> {
  const embeddedPayments = invoice?.payments?.data ?? []
  for (const item of embeddedPayments) {
    if (item.payment.type !== 'payment_intent') continue
    const paymentIntentId = stripeId(item.payment.payment_intent)
    if (paymentIntentId) return paymentIntentId
  }

  // Some webhook payloads omit the expandable invoice payments list. Fetch it so
  // refunds can still be linked to the renewal row even when the event arrives later.
  const payments = await stripe.invoicePayments.list({ invoice: invoiceId, limit: 100 })
  for (const item of payments.data) {
    if (item.payment.type !== 'payment_intent') continue
    const paymentIntentId = stripeId(item.payment.payment_intent)
    if (paymentIntentId) return paymentIntentId
  }
  return null
}

/** Applies cumulative refund amounts after either the donation or its invoice is linked. */
async function applyPendingRefunds(tx: Tx, row: DonationRefundRow) {
  if (row.livemode === null) return row
  const matches = [
    eq(stripeRefunds.donationId, row.id),
    ...(row.stripePaymentIntentId ? [eq(stripeRefunds.paymentIntentId, row.stripePaymentIntentId)] : []),
  ]

  const [refunds] = await tx
    .select({ amount: sql<number>`coalesce(sum(${stripeRefunds.amountRefunded}), 0)::int` })
    .from(stripeRefunds)
    .where(and(eq(stripeRefunds.livemode, row.livemode), or(...matches)))
  const grossAmount = row.amountReceived ?? row.amount
  const amountRefunded = Math.max(row.amountRefunded ?? 0, Math.min(Number(refunds?.amount ?? 0), grossAmount))
  if (!amountRefunded) return row

  const [updated] = await tx
    .update(donations)
    .set({
      amountRefunded,
      status: amountRefunded >= grossAmount ? 'refunded' : 'partially_refunded',
      statusReason: 'refunded_in_stripe',
      updatedAt: new Date(),
    })
    .where(eq(donations.id, row.id))
    .returning()
  return updated ?? row
}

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

  const invoiceId = stripeId(session.invoice) ?? stored.stripeInvoiceId
  const expandedInvoice = typeof session.invoice === 'object' ? session.invoice : null
  const paymentIntentId = stripeId(session.payment_intent) ?? stored.stripePaymentIntentId ??
    (invoiceId ? await paymentIntentFromInvoice(invoiceId, expandedInvoice) : null)
  const derived = eventType === 'checkout.session.async_payment_failed'
    ? { status: 'failed' as const, reason: 'async_payment_failed' }
    : statusFromCheckoutSession(session, stored)

  // Stripe does not guarantee event order. Once a gift is paid, a late checkout event
  // (e.g. `completed` with payment_status 'unpaid') must not move it backwards; only a
  // refund, handled by `charge.refunded`, may change a paid row.
  const protectedStatuses = derived.status === 'paid' ? terminalStatuses : [...terminalStatuses, 'paid']

  const [updated] = await tx
    .update(donations)
    .set({
      status: derived.status,
      statusReason: derived.reason,
      amountReceived: derived.status === 'paid' ? session.amount_total : stored.amountReceived,
      stripeSessionId: session.id,
      stripeInvoiceId: invoiceId,
      stripePaymentIntentId: paymentIntentId,
      stripeCustomerId: stripeId(session.customer) ?? stored.stripeCustomerId,
      stripeSubscriptionId: stripeId(session.subscription) ?? stored.stripeSubscriptionId,
      subscriptionStatus: session.subscription ? (stored.subscriptionStatus ?? 'active') : null,
      livemode: session.livemode,
      updatedAt: new Date(),
    })
    .where(and(eq(donations.id, donationId), notInArray(donations.status, protectedStatuses)))
    .returning()
  if (updated) await applyPendingRefunds(tx, updated)
}

/** Updates the original gift for the subscription's first invoice and creates one row per renewal. */
async function handleInvoice(tx: Tx, invoice: Stripe.Invoice, paid: boolean) {
  const subscriptionId = stripeId(invoice.parent?.subscription_details?.subscription)
  const invitedDonationId = invoice.parent?.subscription_details?.metadata?.donationId
  if (!invoice.id || !subscriptionId) return

  const paymentIntentId = await paymentIntentFromInvoice(invoice.id, invoice)
  let [origin] = await tx.select().from(donations).where(and(eq(donations.stripeSubscriptionId, subscriptionId), isNull(donations.parentDonationId))).limit(1)
  if (!origin && invitedDonationId) {
    const [metadataOrigin] = await tx.select().from(donations).where(and(eq(donations.id, invitedDonationId), isNull(donations.parentDonationId))).limit(1)
    origin = metadataOrigin
  }
  if (!origin) {
    console.warn('Stripe invoice has no matching donation record')
    return
  }
  if (origin.livemode !== null && origin.livemode !== invoice.livemode) {
    console.warn('Stripe invoice mode differs from the recorded donation; ignored')
    return
  }

  if (invoice.billing_reason === 'subscription_create') {
    const [initialGift] = await tx
      .update(donations)
      .set({
        stripeInvoiceId: invoice.id,
        stripePaymentIntentId: paymentIntentId ?? origin.stripePaymentIntentId,
        stripeSubscriptionId: subscriptionId,
        livemode: invoice.livemode,
        status: sql`case when ${donations.status} in ('paid', 'refunded', 'partially_refunded') then ${donations.status} else ${paid ? 'paid' : 'failed'} end`,
        statusReason: sql`case when ${donations.status} in ('paid', 'refunded', 'partially_refunded') then ${donations.statusReason} else ${paid ? 'subscription_initial_payment' : 'initial_payment_failed'} end`,
        amountReceived: sql`case when ${donations.status} in ('paid', 'refunded', 'partially_refunded') then ${donations.amountReceived} when ${paid} then ${invoice.amount_paid} else ${donations.amountReceived} end`,
        updatedAt: new Date(),
      })
      .where(eq(donations.id, origin.id))
      .returning()
    if (initialGift) await applyPendingRefunds(tx, initialGift)
    return
  }

  const nextStatus = paid ? 'paid' : 'failed'
  const nextReason = paid ? 'subscription_renewal' : 'renewal_payment_failed'
  const [renewal] = await tx
    .insert(donations)
    .values({
      id: randomUUID(),
      parentDonationId: origin.id,
      stripeInvoiceId: invoice.id,
      stripePaymentIntentId: paymentIntentId,
      amountRefunded: 0,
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
      status: nextStatus,
      statusReason: nextReason,
    })
    .onConflictDoUpdate({
      target: donations.stripeInvoiceId,
      set: {
        stripePaymentIntentId: paymentIntentId ? sql`coalesce(${donations.stripePaymentIntentId}, ${paymentIntentId})` : donations.stripePaymentIntentId,
        status: sql`case when ${donations.status} in ('paid', 'refunded', 'partially_refunded') then ${donations.status} else ${nextStatus} end`,
        statusReason: sql`case when ${donations.status} in ('paid', 'refunded', 'partially_refunded') then ${donations.statusReason} else ${nextReason} end`,
        amountReceived: sql`case when ${donations.status} in ('paid', 'refunded', 'partially_refunded') then ${donations.amountReceived} else ${paid ? invoice.amount_paid : donations.amountReceived} end`,
        updatedAt: new Date(),
      },
    })
    .returning()
  if (renewal) await applyPendingRefunds(tx, renewal)
}

async function handleSubscription(tx: Tx, subscription: Stripe.Subscription) {
  await tx.update(donations).set({ subscriptionStatus: subscription.status, updatedAt: new Date() }).where(eq(donations.stripeSubscriptionId, subscription.id))
}

async function handleRefund(tx: Tx, charge: Stripe.Charge) {
  const paymentIntentId = stripeId(charge.payment_intent)
  const donationId = charge.metadata?.donationId ?? null
  if (!paymentIntentId && !donationId) return
  if (charge.amount_refunded <= 0) return

  await tx
    .insert(stripeRefunds)
    .values({
      chargeId: charge.id,
      donationId,
      paymentIntentId,
      amount: charge.amount_captured ?? charge.amount,
      amountRefunded: charge.amount_refunded,
      livemode: charge.livemode,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: stripeRefunds.chargeId,
      set: {
        donationId: donationId ? sql`coalesce(${stripeRefunds.donationId}, ${donationId})` : stripeRefunds.donationId,
        paymentIntentId: paymentIntentId ? sql`coalesce(${stripeRefunds.paymentIntentId}, ${paymentIntentId})` : stripeRefunds.paymentIntentId,
        amount: charge.amount_captured ?? charge.amount,
        amountRefunded: charge.amount_refunded,
        livemode: charge.livemode,
        updatedAt: new Date(),
      },
    })

  const matches = [
    ...(paymentIntentId ? [eq(donations.stripePaymentIntentId, paymentIntentId)] : []),
    ...(donationId ? [eq(donations.id, donationId)] : []),
  ]
  const rows = await tx.select().from(donations).where(and(or(...matches), or(eq(donations.livemode, charge.livemode), isNull(donations.livemode))))
  for (const row of rows) {
    const [mapped] = await tx
      .update(donations)
      .set({
        stripePaymentIntentId: paymentIntentId ?? row.stripePaymentIntentId,
        amountReceived: row.amountReceived ?? charge.amount_captured ?? charge.amount,
        livemode: charge.livemode,
        updatedAt: new Date(),
      })
      .where(eq(donations.id, row.id))
      .returning()
    if (mapped) await applyPendingRefunds(tx, mapped)
  }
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
