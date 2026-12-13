import Link from 'next/link'
import { CmsEditorLink } from '@/components/admin/cms-editor-link'
import { can, type Permission, type Staff } from '@/lib/authz'
import { roleLabels } from '@/lib/staff'

export const adminSections: { href: string; label: string; permission: Permission; description: string }[] = [
  { href: '/admin/inquiries', label: 'Inquiries', permission: 'inquiries:read', description: 'Assistance requests, volunteer interest, and contact messages.' },
  { href: '/admin/donations', label: 'Donations', permission: 'donations:read', description: 'Stripe-reconciled one-time gifts, monthly gifts, and renewals.' },
  { href: '/admin/email/inbox', label: 'Email inbox', permission: 'email:read', description: 'Messages received on the organization domain.' },
  { href: '/admin/email/compose', label: 'Compose', permission: 'email:send', description: 'Send a one-off message from the organization domain.' },
  { href: '/admin/audit', label: 'Audit log', permission: 'audit:read', description: 'Who viewed, exported, replied to, or archived records.' },
  { href: '/admin/news', label: 'News editor', permission: 'news:manage', description: 'Write, review, and publish verified updates to the public News & Updates page.' },
]

export function AdminNav({ staff, current }: { staff: Staff; current: string }) {
  const sections = adminSections.filter((section) => can(staff, section.permission))
  return (
    <div className="mb-8 flex flex-col gap-4 border-b border-border pb-6 md:flex-row md:items-center md:justify-between">
      <nav aria-label="Admin sections" className="flex flex-wrap gap-2">
        <Link href="/admin" aria-current={current === '/admin' ? 'page' : undefined} className="inline-flex min-h-10 items-center rounded-sm border border-border px-3 text-sm font-semibold text-foreground hover:bg-muted aria-[current=page]:bg-primary aria-[current=page]:text-primary-foreground">Overview</Link>
        {sections.map((section) => (
          <Link key={section.href} href={section.href} aria-current={current === section.href ? 'page' : undefined} className="inline-flex min-h-10 items-center rounded-sm border border-border px-3 text-sm font-semibold text-foreground hover:bg-muted aria-[current=page]:bg-primary aria-[current=page]:text-primary-foreground">{section.label}</Link>
        ))}
        <CmsEditorLink staff={staff} compact />
      </nav>
      <p className="text-sm text-muted-foreground">Signed in as <span className="font-semibold text-foreground">{staff.email}</span> · {roleLabels[staff.role]}</p>
    </div>
  )
}
