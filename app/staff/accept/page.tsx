import type { Metadata } from 'next'
import { Container, PageHero } from '@/components/site-sections'
import { AcceptInviteForm } from '@/components/staff/staff-forms'
import { findActiveToken } from '@/lib/staff-tokens'

export const metadata: Metadata = { title: 'Accept staff invitation', robots: { index: false, follow: false }, referrer: 'no-referrer' }

export default async function AcceptInvitePage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams
  const invite = await findActiveToken(token, 'invite')

  return <>
    <PageHero eyebrow="Private access" title="Accept your staff invitation." description="This one-time link was emailed to you by a Shepherds Not Sheep owner. It creates your account and confirms your email in one step." />
    <section className="bg-[#ebe6dc] py-16 sm:py-24">
      <Container className="max-w-xl">
        {invite && token
          ? <AcceptInviteForm token={token} email={invite.email} />
          : <p role="alert" className="border border-navy/15 bg-cream p-6 text-base leading-7 text-charcoal">This invitation link is invalid, expired, or already used. Ask an owner to send a new invitation.</p>}
      </Container>
    </section>
  </>
}
