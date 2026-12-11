import type { Metadata } from 'next'
import { EmailComposer } from '@/components/admin/email-composer'
import { Container, PageHero } from '@/components/site-sections'
import { requireStaffPage } from '@/lib/authz'
import { AdminNav } from '@/components/admin/admin-nav'

export const metadata: Metadata = { title: 'Compose email' }

export default async function AdminEmailComposePage() {
  const staff = await requireStaffPage('email:send')

  const domain = process.env.RESEND_EMAIL_DOMAIN
  return <><PageHero eyebrow="Private dashboard" title="Compose an email." description="Send a one-off HTML or plain-text message to external recipients through Resend." /><section className="bg-[#ebe6dc] py-12 sm:py-20"><Container><AdminNav staff={staff} current="/admin/email/compose" /><EmailComposer defaultFrom={`contact@${domain || 'shepherdsnotsheep.org'}`} /></Container></section></>
}
