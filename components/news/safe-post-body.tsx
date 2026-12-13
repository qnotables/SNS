import { sanitizeNewsMarkdown } from '@/lib/news-content'

/** CMS Markdown can contain raw HTML, so sanitize the renderer output before it reaches the page. */
export function SafePostBody({ markdown }: { markdown: string }) {
  const html = sanitizeNewsMarkdown(markdown)
  return <div className="v0-cms-content" dangerouslySetInnerHTML={{ __html: html }} />
}
