import type { Metadata } from 'next'
import Link from 'next/link'
import { CircleCheck, Clock, CircleAlert, FlaskConical } from 'lucide-react'
import { Container, PageHero } from '@/components/site-sections'
import { stripe } from '@/lib/stripe'

export const metadata: Metadata = { title: 'Thank you', robots: { index: false, follow: false } }

type ThankYouProps = { searchParams: Promise<{ session_id?: string }> }

type Outcome = { tone: 'confirmed' | 'processing' | 'unknown' | 'test'; title: string; body: string }

/** Reads the session from Stripe to describe the outcome. It never updates donation records. */
async function describeOutcome(sessionId: string | undefined): Promise<Outcome> {
  const unknown: Outcome = { tone: 'unknown', title: 'We could not confirm this payment yet.', body: 'If you completed checkout, Stripe will email your receipt. Your donation record updates automatically once Stripe confirms payment.' }
  if (!sessionId || !/^cs_(test|live)_[A-Za-z0-9]{10,200}$/.test(sessionId)) return unknown
  try {
    const session = await stripe.checkout.sessions.retrieve(sessionId)
    const amount = typeof session.amount_total === 'number' ? (session.amount_total / 100).toLocaleString('en-US', { style: 'currency', currency: (session.currency ?? 'usd').toUpperCase() }) : null
    const cadence = session.mode === 'subscription' ? ' monthly' : ''
    if (!session.livemode) {
      return { tone: 'test', title: 'Test transaction recorded.', body: `This${cadence} checkout${amount ? ` of ${amount}` : ''} ran in Stripe test mode. No real card was charged, no tax receipt is issued, and it is not counted as a donation.` }
    }
    if (session.status === 'complete' && session.payment_status === 'paid') {
      return { tone: 'confirmed', title: 'Thank you. Your gift is confirmed.', body: `Stripe confirmed your${cadence} donation${amount ? ` of ${amount}` : ''}. A receipt is on its way to your email.` }
    }
    if (session.status === 'complete') {
      return { tone: 'processing', title: 'Thank you. Your payment is processing.', body: 'Some payment methods take a few days to clear. We record your donation as complete only after Stripe confirms it.' }
    }
    return unknown
  } catch {
    return unknown
  }
}

const icons = { confirmed: CircleCheck, processing: Clock, unknown: CircleAlert, test: FlaskConical }

export default async function ThankYouPage({ searchParams }: ThankYouProps) {
  const { session_id: sessionId } = await searchParams
  const outcome = await describeOutcome(sessionId)
  const Icon = icons[outcome.tone]

  return <>
    <PageHero eyebrow="Support the mission" title="Thank you for standing with veterans." description="Every gift is recorded against the program you chose and reconciled with Stripe." />
    <section className="bg-background py-16 sm:py-24">
      <Container className="max-w-2xl">
        <div role="status" className="flex flex-col gap-4 rounded-sm border border-border bg-card p-6 sm:p-8">
          <div className="flex items-center gap-3">
            <Icon className="size-6 shrink-0 text-primary" aria-hidden="true" />
            <h2 className="text-2xl font-semibold text-foreground text-balance">{outcome.title}</h2>
          </div>
          <p className="text-base leading-7 text-muted-foreground text-pretty">{outcome.body}</p>
          {outcome.tone !== 'test' && <p className="text-sm leading-6 text-muted-foreground">Shepherds Not Sheep is an IRS-recognized 501(c)(3) nonprofit. Donations are tax-deductible to the extent allowed by law. Questions about your gift? <Link href="/contact" className="font-semibold text-primary underline underline-offset-4">Contact us</Link>.</p>}
          <div className="flex flex-wrap gap-3 pt-2">
            <Link href="/" className="inline-flex min-h-11 items-center rounded-sm bg-primary px-5 text-sm font-semibold text-primary-foreground">Return home</Link>
            <Link href="/transparency" className="inline-flex min-h-11 items-center rounded-sm border border-primary px-5 text-sm font-semibold text-primary">See how we report</Link>
          </div>
        </div>
      </Container>
    </section>
  </>
}
