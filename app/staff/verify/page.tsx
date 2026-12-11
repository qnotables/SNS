import type { Metadata } from 'next'
import { Container, PageHero } from '@/components/site-sections'
import { ConfirmEmailForm } from '@/components/staff/staff-forms'
import { isWellFormedToken } from '@/lib/token-crypto'

export const metadata: Metadata = { title: 'Confirm staff email', robots: { index: false, follow: false }, referrer: 'no-referrer' }

export default async function VerifyEmailPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams

  return <>
    <PageHero eyebrow="Private access" title="Confirm your email." description="One last step before your staff tools unlock." />
    <section className="bg-[#ebe6dc] py-16 sm:py-24">
      <Container className="max-w-xl">
        {isWellFormedToken(token)
          ? <ConfirmEmailForm token={token} />
          : <p role="alert" className="border border-navy/15 bg-cream p-6 text-base leading-7 text-charcoal">This verification link is incomplete. Open the most recent link from your email, or sign in to request a new one.</p>}
      </Container>
    </section>
  </>
}
