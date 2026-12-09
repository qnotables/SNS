import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { Container, PageHero } from '@/components/site-sections'
import { SendVerificationButton } from '@/components/staff/staff-forms'
import { getStaffState } from '@/lib/authz'

export const metadata: Metadata = { title: 'Verify your email' }

export default async function AdminVerifyEmailPage() {
  const state = await getStaffState()
  if (state.kind === 'anonymous') redirect('/sign-in')
  if (state.kind !== 'unverified') redirect('/admin')

  return <>
    <PageHero eyebrow="Private dashboard" title="Verify your email to continue." description="Staff access to veteran and donor records requires a confirmed email address. This protects the people who trust us with their information." />
    <section className="bg-[#ebe6dc] py-16 sm:py-24">
      <Container className="max-w-xl">
        <SendVerificationButton email={state.email} />
      </Container>
    </section>
  </>
}
