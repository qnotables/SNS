import { ArrowUpRight } from 'lucide-react'
import { headers } from 'next/headers'
import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { can, type Staff } from '@/lib/authz'
import { cmsEditorPreviewUrl } from '@/lib/cms-preview-url'
import { createCmsEditorTicket, cmsEditorTicketParameter } from '@/lib/cms-editor-token'

export async function CmsEditorLink({ staff, compact = false }: { staff: Staff; compact?: boolean }) {
  if (!can(staff, 'news:manage')) return null
  const editorUrl = cmsEditorPreviewUrl((await headers()).get('host'))
  if (!editorUrl) return null
  const ticket = createCmsEditorTicket(staff)
  const buttonClassName = cn(
    buttonVariants({ variant: compact ? 'outline' : 'default', size: compact ? 'default' : 'lg' }),
    compact && 'min-h-10 rounded-sm px-3 font-semibold',
  )

  return <form action={`${editorUrl}/__sns/cms-access`} method="post" target="_blank">
    <input type="hidden" name={cmsEditorTicketParameter} value={ticket} />
    <button type="submit" className={buttonClassName}>
      {compact ? 'Blog editor' : 'Open Blog Editor'} <ArrowUpRight aria-hidden="true" data-icon="inline-end" />
    </button>
  </form>
}
