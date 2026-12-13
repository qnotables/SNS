import type { Metadata } from 'next'
import Link from 'next/link'
import { desc, eq, isNull } from 'drizzle-orm'
import { AdminNav } from '@/components/admin/admin-nav'
import { Container, PageHero } from '@/components/site-sections'
import { recordAudit } from '@/lib/audit'
import { requireStaffPage } from '@/lib/authz'
import { db } from '@/lib/db'
import { donations } from '@/lib/db/schema'
import { summarizeRevenue } from '@/lib/stripe-mode'

export const metadata: Metadata = { title: 'Donation dashboard' }

const filters = [
  { value: 'live', label: 'Live donations' },
  { value: 'test', label: 'Test transactions' },
  { value: 'unclassified', label: 'Unclassified' },
  { value: 'all', label: 'All records' },
] as const
type Filter = (typeof filters)[number]['value']

function formatCents(cents: number) {
  return (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' })
}

function ModeBadge({ livemode }: { livemode: boolean | null }) {
  if (livemode === true) return <span className="inline-flex rounded-sm bg-primary px-2 py-0.5 text-xs font-semibold text-primary-foreground">Live</span>
  if (livemode === false) return <span className="inline-flex rounded-sm border border-gold bg-gold/15 px-2 py-0.5 text-xs font-semibold text-navy">Test</span>
  return <span className="inline-flex rounded-sm border border-border px-2 py-0.5 text-xs font-semibold text-muted-foreground">Unclassified</span>
}

export default async function AdminDonationsPage({ searchParams }: { searchParams: Promise<{ mode?: string }> }) {
  const staff = await requireStaffPage('donations:read')
  const requested = (await searchParams).mode
  const filter: Filter = filters.some((item) => item.value === requested) ? (requested as Filter) : 'live'

  const where = filter === 'live' ? eq(donations.livemode, true) : filter === 'test' ? eq(donations.livemode, false) : filter === 'unclassified' ? isNull(donations.livemode) : undefined
  const rows = await db.select().from(donations).where(where).orderBy(desc(donations.createdAt)).limit(250)
  // Totals always come from live paid gifts, whichever filter is showing.
  const summary = summarizeRevenue(await db.select({ status: donations.status, livemode: donations.livemode, amount: donations.amount, amountReceived: donations.amountReceived, amountRefunded: donations.amountRefunded }).from(donations))
  await recordAudit(staff, { action: 'donation.list.view', targetType: 'donation', metadata: { rows: rows.length, filter } })

  return <>
    <PageHero eyebrow="Private dashboard" title="Donation records." description="Totals include only live-mode gifts that Stripe has confirmed. Test transactions are kept for auditing and are never counted as revenue or receipted." />
    <section className="bg-[#ebe6dc] py-12 sm:py-20">
      <Container>
        <AdminNav staff={staff} current="/admin/donations" />
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="border border-navy/15 bg-cream p-5"><p className="eyebrow text-olive">Confirmed live revenue</p><p className="mt-3 text-3xl font-semibold text-navy">{formatCents(summary.totalCents)}</p></div>
          <div className="border border-navy/15 bg-cream p-5"><p className="eyebrow text-olive">Live gifts counted</p><p className="mt-3 text-3xl font-semibold text-navy">{summary.paidCount + summary.partiallyRefundedCount}</p><p className="mt-1 text-xs text-charcoal/70">{summary.partiallyRefundedCount} partially refunded</p></div>
          <div className="border border-navy/15 bg-cream p-5"><p className="eyebrow text-olive">Excluded from totals</p><p className="mt-3 text-3xl font-semibold text-navy">{summary.excludedTestCount + summary.unclassifiedCount}</p><p className="mt-1 text-xs text-charcoal/70">{summary.excludedTestCount} test · {summary.unclassifiedCount} unclassified</p></div>
        </div>
        <nav aria-label="Filter donation records" className="mt-10 flex flex-wrap gap-2">
          {filters.map((item) => <Link key={item.value} href={`/admin/donations?mode=${item.value}`} aria-current={filter === item.value ? 'page' : undefined} className="inline-flex min-h-10 items-center rounded-sm border border-navy/20 px-3 text-sm font-semibold text-navy hover:bg-navy/5 aria-[current=page]:bg-navy aria-[current=page]:text-cream">{item.label}</Link>)}
        </nav>
        <div className="mt-4 overflow-x-auto border border-navy/15 bg-cream">
          <table className="w-full min-w-[860px] text-left text-sm">
            <caption className="sr-only">{filters.find((item) => item.value === filter)?.label}</caption>
            <thead className="border-b border-navy/15 bg-navy text-cream"><tr><th scope="col" className="px-4 py-4 font-semibold">Date</th><th scope="col" className="px-4 py-4 font-semibold">Mode</th><th scope="col" className="px-4 py-4 font-semibold">Donor</th><th scope="col" className="px-4 py-4 font-semibold">Program</th><th scope="col" className="px-4 py-4 font-semibold">Type</th><th scope="col" className="px-4 py-4 font-semibold">Amount</th><th scope="col" className="px-4 py-4 font-semibold">Status</th></tr></thead>
            <tbody>
              {rows.length ? rows.map((row) => <tr key={row.id} className="border-b border-navy/10 last:border-0">
                <td className="px-4 py-4 text-charcoal/70">{row.createdAt.toLocaleDateString('en-US')}</td>
                <td className="px-4 py-4"><ModeBadge livemode={row.livemode} /></td>
                <td className="px-4 py-4"><div className="font-semibold text-navy">{row.donorName || 'Anonymous'}</div><div className="text-xs text-charcoal/70">{row.donorEmail}</div></td>
                <td className="px-4 py-4 text-charcoal/70">{row.program || '—'}</td>
                <td className="px-4 py-4 capitalize text-charcoal/70">{row.donationType}{row.parentDonationId ? ' (renewal)' : ''}</td>
                <td className="px-4 py-4 font-semibold text-navy">{formatCents(row.amount)}</td>
                <td className="px-4 py-4 capitalize text-charcoal/70">{row.status.replace('_', ' ')}{row.statusReason ? <span className="block text-xs normal-case text-charcoal/70">{row.statusReason.replaceAll('_', ' ')}</span> : null}{row.amountRefunded && row.amountRefunded > 0 ? <span className="block text-xs normal-case text-charcoal/70">Refunded: {formatCents(row.amountRefunded)}</span> : null}</td>
              </tr>) : <tr><td colSpan={7} className="px-4 py-12 text-center text-charcoal/70">No records in this view.</td></tr>}
            </tbody>
          </table>
        </div>
      </Container>
    </section>
  </>
}
