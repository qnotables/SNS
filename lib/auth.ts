import { betterAuth } from 'better-auth'
import { APIError } from 'better-auth/api'
import { pool } from '@/lib/db'
import { findStaffRole } from '@/lib/staff'
import { consumeStaffToken } from '@/lib/staff-tokens'
import { authSecretForEnvironment } from '@/lib/runtime-config'

export const INVITE_TOKEN_HEADER = 'x-sns-invite-token'

export const auth = betterAuth({
  database: pool,
  // Preview and Development get their own secret (SNS_AUTH_SECRET) so a session
  // minted outside production can never be replayed against production.
  secret: authSecretForEnvironment(),
  baseURL:
    process.env.BETTER_AUTH_URL ??
    (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : process.env.VERCEL_URL
        ? `https://${process.env.VERCEL_URL}`
        : process.env.V0_RUNTIME_URL),
  emailAndPassword: {
    enabled: true,
    autoSignIn: true,
    minPasswordLength: 12,
  },
  databaseHooks: {
    user: {
      create: {
        // This site has no public accounts. An account can only be created by presenting a
        // valid, unexpired, single-use invitation token that was emailed to that exact
        // address. Possessing the token proves inbox ownership, so the email is verified.
        before: async (user, context) => {
          const token = context?.headers?.get(INVITE_TOKEN_HEADER) ?? context?.request?.headers.get(INVITE_TOKEN_HEADER)
          const email = user.email.trim().toLowerCase()
          if (!(await findStaffRole(email))) {
            throw new APIError('FORBIDDEN', { message: 'Account creation requires a valid staff invitation.' })
          }
          const invite = await consumeStaffToken(token, 'invite', email)
          if (!invite) {
            throw new APIError('FORBIDDEN', { message: 'Account creation requires a valid staff invitation.' })
          }
          return { data: { ...user, email, emailVerified: true } }
        },
      },
      update: {
        before: async (user) => {
          if (typeof user.email === 'string') {
            throw new APIError('FORBIDDEN', { message: 'Email changes are not permitted.' })
          }
        },
      },
    },
  },
  rateLimit: {
    enabled: true,
    storage: 'database',
    window: 60,
    max: 60,
    customRules: {
      '/sign-in/email': { window: 300, max: 10 },
      '/sign-up/email': { window: 3600, max: 5 },
    },
  },
  trustedOrigins: [
    ...(process.env.NODE_ENV === 'development'
      ? [
          'http://localhost:3000',
          ...(process.env.V0_RUNTIME_URL ? [process.env.V0_RUNTIME_URL] : []),
          ...(process.env.V0_DEV_APP_URL ? [process.env.V0_DEV_APP_URL] : []),
          ...(process.env.V0_BUILD_URL ? [process.env.V0_BUILD_URL] : []),
          ...(process.env.V0_SANDBOX_URL ? [process.env.V0_SANDBOX_URL] : []),
        ]
      : []),
    ...(process.env.NODE_ENV === 'production'
      ? [
          ...(process.env.VERCEL_URL ? [`https://${process.env.VERCEL_URL}`] : []),
          ...(process.env.VERCEL_BRANCH_URL ? [`https://${process.env.VERCEL_BRANCH_URL}`] : []),
          ...(process.env.VERCEL_PROJECT_PRODUCTION_URL
            ? [`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`]
            : []),
        ]
      : []),
  ],
  session: {
    expiresIn: 60 * 60 * 24 * 7,
    updateAge: 60 * 60 * 24,
  },
  ...(process.env.NODE_ENV === 'development'
    ? {
        advanced: {
          // Required by the cross-site v0 preview iframe. Without these
          // attributes, login succeeds but the next request appears signed out.
          defaultCookieAttributes: {
            sameSite: 'none' as const,
            secure: true,
          },
        },
      }
    : {}),
})
