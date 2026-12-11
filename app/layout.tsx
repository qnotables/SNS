import { Analytics } from '@vercel/analytics/next'
import type { Metadata, Viewport } from 'next'
import { CrisisBar } from '@/components/crisis-bar'
import { SiteFooter } from '@/components/site-footer'
import { SiteHeader } from '@/components/site-header'
import { OrganizationData } from '@/components/structured-data'
import { homeDescription, siteName, siteUrl, socialImage } from '@/lib/seo'
import './globals.css'

// Site-wide defaults only. Canonical URLs and og:url are set per route via pageMetadata();
// defining them here would make every page that omits them claim to be the homepage.
export const metadata: Metadata = {
  title: { default: 'Shepherds Not Sheep | Veteran Support & Resources', template: '%s | Shepherds Not Sheep' },
  description: homeDescription,
  metadataBase: new URL(siteUrl),
  openGraph: { siteName, type: 'website', images: [{ url: socialImage, width: 1200, height: 630, alt: siteName }] },
  twitter: { card: 'summary_large_image', images: [socialImage] },
}

export const viewport: Viewport = { colorScheme: 'light', themeColor: '#1d2119' }

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body className="antialiased"><a href="#main-content" className="skip-link">Skip to main content</a><CrisisBar /><SiteHeader /><main id="main-content" tabIndex={-1}>{children}</main><SiteFooter /><OrganizationData />{process.env.NODE_ENV === 'production' && <Analytics />}</body></html>
}
