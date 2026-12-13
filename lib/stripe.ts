import 'server-only'

import Stripe from 'stripe'
import { deploymentEnv, modeFromKey } from '@/lib/stripe-mode'

const secretKey = process.env.STRIPE_SECRET_KEY
if (!secretKey) throw new Error('STRIPE_SECRET_KEY is not configured')

// Fail closed: a live key must never be usable from Preview or Development.
if (modeFromKey(secretKey) === 'live' && deploymentEnv() !== 'production') {
  throw new Error('Refusing to use a live Stripe key outside production.')
}

export const stripe = new Stripe(secretKey)
export const stripeKeyMode = modeFromKey(secretKey)
