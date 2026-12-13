import type { MetadataRoute } from 'next'
import { programs } from '@/lib/programs'
import { cms } from '@/lib/cms'
import { siteUrl } from '@/lib/seo'

export const publicPaths = ['/', '/about', '/our-story', '/our-mission', '/leadership', '/programs', '/veteran-resources', '/veteran-assistance', '/get-involved', '/news', '/contact', '/donate', '/transparency', '/privacy', '/terms', '/accessibility', '/donation-policy', ...programs.map((program) => `/programs/${program.slug}`)]

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const publishedPosts = (await cms.getEntries('news')).filter((post) => post.data.status === 'published')
  const paths = [...publicPaths, ...publishedPosts.map((post) => `/news/${post.slug}`)]
  return paths.map((path) => ({ url: `${siteUrl}${path}`, changeFrequency: path.startsWith('/news') ? 'monthly' : 'yearly', priority: path === '/' ? 1 : ['/veteran-resources', '/donate', '/programs'].includes(path) ? 0.8 : 0.5 }))
}
