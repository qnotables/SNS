'use server'

import { checkBotId } from 'botid/server'
import { eq } from 'drizzle-orm'
import { headers } from 'next/headers'
import { db } from '@/lib/db'
import { donations } from '@/lib/db/schema'
import { withinRateLimit } from '@/lib/rate-limit'
import { clientIp, hashIp } from '@/lib/request'
import { siteUrl } from '@/lib/seo'
import { stripe } from '@/lib/stripe'
import { donationAvailability } from '@/lib/stripe-mode'
import { cleanText, isEmail } from '@/lib/validation'

const MIN_AMOUNT = 5
const MAX_AMOUNT = 25000
const programs = ['Where needed most', 'Stability', 'Veteran advocacy', 'Education & employment', 'Entrepreneurship', 'Community & purpose'] as const

export type CheckoutResult = { url: string } | { error: string }

type ParsedDonation = { amountCents: number; type: 'monthly' | 'one-time'; name: string; email: string; program: string }

function parseDonation(input: FormData): { donation: ParsedDonation } | { error: string } {
  const rawAmount = String(input.get('amount') ?? '')
  const amount = /^\d{1,6}$/.test(rawAmount) ? Number(rawAmount) : Number.NaN
  const type = input.get('donationType') === 'monthly' ? 'monthly' : 'one-time'
  const name = cleanText(input.get('name'), 120)
  const email = cleanText(input.get('email'), 254).toLowerCase()
  const requestedProgram = cleanText(input.get('program'), 120)
  const program = (programs as readonly string[]).includes(requestedProgram) ? requestedProgram : programs[0]

  if (!Number.isInteger(amount) || amount < MIN_AMOUNT || amount > MAX_AMOUNT) {
    return { error: `Choose a whole-dollar amount between $${MIN_AMOUNT} and $${MAX_AMOUNT.toLocaleString()}.` } as const
  }
  if (!name || !isEmail(email)) return { error: 'Enter your name and a valid email address.' } as const

  return { donation: { amountCents: amount * 100, type, name, email, program } } as const
}

async function checkoutOrigin(requestHeaders: Headers) {
  if (process.env.VERCEL_ENV === 'production') return siteUrl
  const host = requestHeaders.get('x-forwarded-host') ?? requestHeaders.get('host')
  const protocol = requestHeaders.get('x-forwarded-proto') ?? 'https'
  if (host) return `${protocol}://${host}`
  return process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : 'http://localhost:3000'
}

/**
 * Records the intended donation server-side first, then opens Stripe Checkout for
 * exactly that amount. The row only becomes `paid` from a verified Stripe webhook.
 */
export async function createDonationCheckout(input: FormData): Promise<CheckoutResult> {
  const availability = donationAvailability()
  if (!availability.enabled) return { error: 'Online giving is not open yet. Please contact us if you would like to give.' }

  const parsed = parseDonation(input)
  if ('error' in parsed) return { error: parsed.error }
  const { donation } = parsed

  if ((await checkBotId()).isBot) return { error: 'We could not verify this request. Please refresh the page and try again.' }

  const requestHeaders = await headers()
  if (!(await withinRateLimit(`checkout:${hashIp(clientIp(requestHeaders))}`, 10, 600, 'closed'))) {
    return { error: 'Too many checkout attempts from this connection. Please wait a few minutes and try again.' }
  }

  const donationId = crypto.randomUUID()
  await db.insert(donations).values({
    id: donationId,
    donorName: donation.name,
    donorEmail: donation.email,
    amount: donation.amountCents,
    currency: 'usd',
    donationType: donation.type,
    program: donation.program,
    status: 'pending',
    livemode: availability.mode === 'live',
    amountRefunded: 0,
  })

  const origin = await checkoutOrigin(requestHeaders)
  const metadata = { donationId, program: donation.program, donationType: donation.type }

  try {
    const session = await stripe.checkout.sessions.create(
      {
        mode: donation.type === 'monthly' ? 'subscription' : 'payment',
        ...(donation.type === 'one-time' ? { submit_type: 'donate' as const, payment_intent_data: { metadata } } : { subscription_data: { metadata } }),
        line_items: [
          {
            price_data: {
              currency: 'usd',
              product_data: {
                name: donation.type === 'monthly' ? 'Monthly donation' : 'One-time donation',
                description: `Shepherds Not Sheep — ${donation.program}`,
              },
              unit_amount: donation.amountCents,
              ...(donation.type === 'monthly' ? { recurring: { interval: 'month' as const } } : {}),
            },
            quantity: 1,
          },
        ],
        customer_email: donation.email,
        client_reference_id: donationId,
        metadata,
        success_url: `${origin}/donate/thank-you?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${origin}/donate?canceled=1`,
      },
      { idempotencyKey: `donation-checkout/${donationId}` },
    )

    await db.update(donations).set({ stripeSessionId: session.id, updatedAt: new Date() }).where(eq(donations.id, donationId))
    if (!session.url) return { error: 'Checkout is unavailable right now. Please try again.' }
    return { url: session.url }
  } catch (error) {
    console.error('Stripe checkout creation failed:', error instanceof Error ? error.name : 'unknown')
    await db.update(donations).set({ status: 'failed', statusReason: 'checkout_create_failed', updatedAt: new Date() }).where(eq(donations.id, donationId))
    return { error: 'Secure checkout is unavailable right now. Please try again shortly.' }
  }
}
