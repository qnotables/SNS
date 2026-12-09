import type { MetadataRoute } from 'next'
import { siteUrl } from '@/lib/seo'

export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: '*', allow: '/', disallow: ['/admin', '/api/', '/sign-in', '/sign-up', '/staff/', '/donate/thank-you'] }, sitemap: `${siteUrl}/sitemap.xml`, host: siteUrl }
}
