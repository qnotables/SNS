import { ArrowUpRight } from 'lucide-react'
import { headers } from 'next/headers'
import { buttonVariants } from '@/components/ui/button'
import { can, type Staff } from '@/lib/authz'
import { cmsEditorPreviewUrl } from '@/lib/cms-preview-url'
import { createCmsEditorTicket, cmsEditorTicketParameter } from '@/lib/cms-editor-token'

export async function CmsEditorLink({ staff }: { staff: Staff }) {
  if (!can(staff, 'news:manage')) return null
  const editorUrl = cmsEditorPreviewUrl((await headers()).get('host'))
  if (!editorUrl) return null
  const ticket = createCmsEditorTicket(staff)

  return <form action={`${editorUrl}/__sns/cms-access`} method="post" target="_blank">
    <input type="hidden" name={cmsEditorTicketParameter} value={ticket} />
    <button type="submit" className={buttonVariants({ size: 'lg' })}>
      Open Blog Editor <ArrowUpRight aria-hidden="true" data-icon="inline-end" />
    </button>
  </form>
}
