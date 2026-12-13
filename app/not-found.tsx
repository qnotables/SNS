import type { Metadata } from 'next'
import Link from 'next/link'
import { Container } from '@/components/site-sections'

export const metadata: Metadata = { title: 'Page not found', robots: { index: false, follow: true } }

const destinations = [
  { href: '/veteran-assistance', label: 'Get help', description: 'Send a non-urgent message to our team.' },
  { href: '/veteran-resources', label: 'Veteran resources', description: 'Search official benefits, housing, and support providers.' },
  { href: '/programs', label: 'Our programs', description: 'See the six program pillars we are developing.' },
  { href: '/donate', label: 'Support the mission', description: 'Make a secure one-time or monthly gift.' },
]

export default function NotFound() {
  return (
    <section className="bg-background py-16 sm:py-24">
      <Container className="max-w-3xl">
        <p className="eyebrow text-olive">Error 404</p>
        <h1 className="mt-4 text-4xl font-semibold tracking-tight text-foreground text-balance sm:text-5xl">We could not find that page.</h1>
        <p className="mt-5 text-base leading-7 text-muted-foreground text-pretty">The link may be out of date, or the page may have moved. These are the places most people are looking for:</p>
        <ul className="mt-10 grid gap-4 sm:grid-cols-2">
          {destinations.map((item) => (
            <li key={item.href}>
              <Link href={item.href} className="flex h-full flex-col gap-1 rounded-sm border border-border bg-card p-5 hover:border-primary">
                <span className="font-semibold text-foreground">{item.label}</span>
                <span className="text-sm leading-6 text-muted-foreground">{item.description}</span>
              </Link>
            </li>
          ))}
        </ul>
        <p className="mt-10 text-sm leading-6 text-muted-foreground">If you are in crisis, call <a href="tel:988" className="font-semibold text-foreground underline underline-offset-4">988 and press 1</a>, or text <a href="sms:838255" className="font-semibold text-foreground underline underline-offset-4">838255</a>.</p>
      </Container>
    </section>
  )
}
