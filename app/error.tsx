'use client'

import Link from 'next/link'
import { Container } from '@/components/site-sections'

export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <section className="bg-background py-16 sm:py-24">
      <Container className="max-w-2xl">
        <p className="eyebrow text-olive">Something went wrong</p>
        <h1 className="mt-4 text-4xl font-semibold tracking-tight text-foreground text-balance">This page did not load correctly.</h1>
        <p className="mt-5 text-base leading-7 text-muted-foreground text-pretty">Please try again. If the problem continues, you can still reach us through the contact page.</p>
        <div className="mt-8 flex flex-wrap gap-3">
          <button type="button" onClick={reset} className="inline-flex min-h-11 items-center rounded-sm bg-primary px-5 text-sm font-semibold text-primary-foreground">Try again</button>
          <Link href="/contact" className="inline-flex min-h-11 items-center rounded-sm border border-primary px-5 text-sm font-semibold text-primary">Contact us</Link>
        </div>
        <p className="mt-10 text-sm leading-6 text-muted-foreground">If you are in crisis, call <a href="tel:988" className="font-semibold text-foreground underline underline-offset-4">988 and press 1</a>.</p>
      </Container>
    </section>
  )
}
