import { z } from 'zod'
import { defaultSchema, defineCollection, defineConfig, fields } from 'v0-cms/config'

const imageField = fields.image().optional().refine((value) => {
  if (!value) return true
  if (value.startsWith('/v0-cms/')) return true
  try {
    return new URL(value).protocol === 'https:'
  } catch {
    return false
  }
}, 'Use an uploaded CMS image or an HTTP(S) image URL.')

const safeLink = fields.url().refine((value) => new URL(value).protocol === 'https:', 'Use an HTTPS URL.')

export const newsSchema = defaultSchema.extend({
  image: imageField,
  category: z.enum([
    'Organizational update',
    'Program development',
    'Veteran resources',
    'Community',
    'Announcement',
  ]).default('Organizational update'),
  author: fields.text().default('Shepherds Not Sheep'),
  featured: z.boolean().default(false),
  imageAlt: z.string().trim().max(240).optional(),
  relatedLinks: z.array(z.object({
    label: z.string().trim().min(1).max(80),
    url: safeLink,
  })).default([]),
})

export default defineConfig({
  collections: {
    news: defineCollection({
      label: 'News & Updates',
      schema: newsSchema,
      sortBy: 'date',
      sortOrder: 'desc',
    }),
  },
})
