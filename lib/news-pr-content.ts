import { z } from 'zod'
import { newsSchema } from '@/v0-cms.config'

const httpsUrl = z.string().max(2048).url().refine((value) => new URL(value).protocol === 'https:', 'Use an HTTPS URL.')

export const newsEditorContentSchema = newsSchema.extend({
  title: z.string().trim().min(1).max(160).refine((value) => !/[\u0000-\u001f\u007f]/.test(value), 'Use a single-line title without control characters.'),
  image: newsSchema.shape.image.refine((value) => value === undefined || value.length <= 2048, 'Image URLs must be at most 2048 characters.'),
  description: z.string().trim().max(400).optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(12).default([]),
  author: z.string().trim().min(1).max(100).default('Shepherds Not Sheep'),
  relatedLinks: z.array(z.object({
    label: z.string().trim().min(1).max(80),
    url: httpsUrl,
  })).max(8).default([]),
})

export type NewsEditorContent = z.infer<typeof newsEditorContentSchema>

export const newsPrSubmissionSchema = z.object({
  mode: z.enum(['create', 'update']),
  slug: z.string().trim().min(1).max(80).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase letters, numbers, and hyphens for the slug.'),
  content: newsEditorContentSchema,
  body: z.string().trim().min(1).max(50_000).refine((value) => !value.includes('\0'), 'Markdown contains an unsupported character.'),
}).strict()

export type NewsPrSubmission = z.infer<typeof newsPrSubmissionSchema>

export function serializeNewsMarkdown(content: NewsEditorContent, markdown: string) {
  const validated = newsEditorContentSchema.parse(content)
  const frontmatter = Object.entries(validated)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => `${key}: ${JSON.stringify(value)}`)
    .join('\n')
  return `---\n${frontmatter}\n---\n\n${markdown.replace(/\r\n/g, '\n').trim()}\n`
}
