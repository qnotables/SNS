import { headers } from 'next/headers'
import { ArrowUpRight } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button'
import { cmsEditorPreviewUrl } from '@/lib/cms-preview-url'

export async function CmsEditorLink() {
  const editorUrl = cmsEditorPreviewUrl((await headers()).get('host'))
  if (!editorUrl) return null

  return <a href={editorUrl} target="_blank" rel="noopener noreferrer" className={buttonVariants({ size: 'lg' })}>
    Open Blog Editor <ArrowUpRight aria-hidden="true" data-icon="inline-end" />
  </a>
}
