/** @type {import('next').NextConfig} */

// Report-only first: violations are logged in the browser console without blocking
// anything. Tighten script-src with nonces, then switch to the enforcing header.
const contentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://va.vercel-scripts.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "connect-src 'self' https://va.vercel-scripts.com https://vitals.vercel-insights.com",
  "frame-ancestors 'self'",
  "form-action 'self' https://checkout.stripe.com",
  "base-uri 'self'",
  "object-src 'none'",
].join('; ')

const isProductionDeployment = process.env.VERCEL_ENV === 'production'

const nextConfig = {
  outputFileTracingIncludes: {
    '/news/**': ['./.v0-cms/news/**/*.md'],
    '/admin/news': ['./.v0-cms/news/**/*.md'],
    '/admin/news/editor': ['./.v0-cms/news/**/*.md'],
    '/sitemap.xml': ['./.v0-cms/news/**/*.md'],
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Strict-Transport-Security', value: 'max-age=63072000' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(self "https://checkout.stripe.com")' },
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'Content-Security-Policy-Report-Only', value: contentSecurityPolicy },
          ...(isProductionDeployment ? [] : [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }]),
        ],
      },
      {
        source: '/(admin|sign-in|sign-up|staff|api)(.*)',
        headers: [
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
          { key: 'Cache-Control', value: 'private, no-store' },
        ],
      },
      {
        // Pages that carry one-time tokens in the URL must never leak them via Referer.
        source: '/staff/(.*)',
        headers: [{ key: 'Referrer-Policy', value: 'no-referrer' }],
      },
    ]
  },
}

export default nextConfig
