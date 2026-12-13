import type { Metadata } from 'next'
import Link from 'next/link'
import { Container, PageHero } from '@/components/site-sections'

export const metadata: Metadata = { title: 'Staff accounts' }

export default function SignUpPage() {
  return <><PageHero eyebrow="Private access" title="Staff accounts are invitation-only." description="An owner sends each new team member a one-time invitation link by email. Open that link to create your account." /><section className="bg-[#ebe6dc] py-16 sm:py-24"><Container className="max-w-xl"><div className="flex flex-col gap-4 border border-navy/15 bg-cream p-6 sm:p-8"><p className="text-base leading-7 text-charcoal">There is no public sign-up. If you were expecting an invitation, check your inbox and spam folder, or ask the owner who invited you to send a new link.</p><p className="text-base leading-7 text-charcoal">Already have an account? <Link href="/sign-in" className="font-semibold text-navy underline underline-offset-4">Sign in</Link>.</p></div></Container></section></>
}
