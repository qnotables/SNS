import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { AdminNav, adminSections } from '@/components/admin/admin-nav'
import { Container, PageHero } from '@/components/site-sections'
import { CmsEditorLink } from '@/components/admin/cms-editor-link'
import { can, getStaffState } from '@/lib/authz'

export const metadata: Metadata = { title: 'Staff dashboard' }

export default async function AdminHomePage() {
  const state = await getStaffState()
  if (state.kind === 'anonymous') redirect('/sign-in')
  if (state.kind === 'unverified') redirect('/admin/verify-email')
  if (state.kind === 'not_staff') {
    return <><PageHero eyebrow="Private dashboard" title="No staff access." description="This account is not on the staff list. If you believe this is a mistake, contact an owner." /></>
  }
  const { staff } = state
  const sections = adminSections.filter((section) => can(staff, section.permission))

  return <>
    <PageHero eyebrow="Private dashboard" title="Staff dashboard." description="You only see the sections your role allows. Every view of private records, export, reply, and archive is written to the audit log." />
    <section className="bg-secondary py-12 sm:py-16">
      <Container>
        <AdminNav staff={staff} current="/admin" />
        {can(staff, 'news:manage') && <div className="mb-6 flex flex-wrap items-center justify-between gap-4 border border-border bg-card p-5"><div><p className="eyebrow text-primary">Publishing</p><p className="mt-1 text-sm text-muted-foreground">Create drafts and publish verified News & Updates.</p></div><CmsEditorLink staff={staff} /></div>}
        {sections.length ? (
          <ul className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {sections.map((section) => (
              <li key={section.href}>
                <Link href={section.href} className="flex h-full flex-col gap-2 rounded-sm border border-border bg-card p-6 hover:border-primary">
                  <span className="text-lg font-semibold text-foreground">{section.label}</span>
                  <span className="text-sm leading-6 text-muted-foreground">{section.description}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-sm border border-border bg-card p-6 text-muted-foreground">Your role does not include any dashboard sections yet. Ask an owner to update your access.</p>
        )}
      </Container>
    </section>
  </>
}
