import Link from 'next/link'
import { ArrowUpRight } from 'lucide-react'
import { headers } from 'next/headers'
import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { can, type Staff } from '@/lib/authz'
import { cmsEditorPreviewUrl } from '@/lib/cms-preview-url'
import { createCmsEditorTicket, cmsEditorTicketParameter } from '@/lib/cms-editor-token'

export async function CmsEditorLink({ staff, compact = false }: { staff: Staff; compact?: boolean }) {
  if (!can(staff, 'news:manage')) return null
  const buttonClassName = cn(
    buttonVariants({ variant: compact ? 'outline' : 'default', size: compact ? 'default' : 'lg' }),
    compact && 'min-h-10 rounded-sm px-3 font-semibold',
  )
  const label = compact ? 'Blog editor' : 'Open Blog Editor'

  if (process.env.VERCEL_ENV === 'production') {
    return <Link href="/admin/news/editor" className={buttonClassName}>{label} <ArrowUpRight aria-hidden="true" data-icon="inline-end" /></Link>
  }

  const editorUrl = cmsEditorPreviewUrl((await headers()).get('host'))
  if (!editorUrl) return null
  const ticket = createCmsEditorTicket(staff)

  return <form action={`${editorUrl}/__sns/cms-access`} method="post" target="_blank">
    <input type="hidden" name={cmsEditorTicketParameter} value={ticket} />
    <button type="submit" className={buttonClassName}>
      {label} <ArrowUpRight aria-hidden="true" data-icon="inline-end" />
    </button>
  </form>
}
