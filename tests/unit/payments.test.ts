import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type Stripe from 'stripe'
import { statusFromCheckoutSession } from '../../lib/donation-status'
import { countsAsRevenue, donationAvailability, expectedMode, modeFromKey, summarizeRevenue, webhookSecretFor } from '../../lib/stripe-mode'

const testKey = ['sk', 'test', 'x'.repeat(24)].join('_')
const liveKey = ['sk', 'live', 'x'.repeat(24)].join('_')

describe('Stripe key and environment mode', () => {
  it('classifies keys by prefix', () => {
    assert.equal(modeFromKey(testKey), 'test')
    assert.equal(modeFromKey(liveKey), 'live')
    assert.equal(modeFromKey('rk_live_abc'), 'live')
    assert.equal(modeFromKey('nonsense'), null)
    assert.equal(modeFromKey(undefined), null)
  })

  it('expects live only in production', () => {
    assert.equal(expectedMode({ VERCEL_ENV: 'production' }), 'live')
    assert.equal(expectedMode({ VERCEL_ENV: 'preview' }), 'test')
    assert.equal(expectedMode({}), 'test')
  })

  it('uses only the live signing secret in production and never falls back to the legacy secret there', () => {
    assert.equal(webhookSecretFor({ VERCEL_ENV: 'production', STRIPE_WEBHOOK_SECRET: 'legacy' }), undefined)
    assert.equal(webhookSecretFor({ VERCEL_ENV: 'production', STRIPE_WEBHOOK_SECRET_LIVE: 'live' }), 'live')
    assert.equal(webhookSecretFor({ VERCEL_ENV: 'preview', STRIPE_WEBHOOK_SECRET_TEST: 'test', STRIPE_WEBHOOK_SECRET: 'legacy' }), 'test')
    assert.equal(webhookSecretFor({ STRIPE_WEBHOOK_SECRET: 'legacy' }), 'legacy')
  })
})

describe('Donation availability (test/live isolation)', () => {
  it('refuses a live key in Preview and Development', () => {
    assert.deepEqual(donationAvailability({ VERCEL_ENV: 'preview', STRIPE_SECRET_KEY: liveKey }), { enabled: false, reason: 'live_key_refused_outside_production' })
    assert.deepEqual(donationAvailability({ STRIPE_SECRET_KEY: liveKey }), { enabled: false, reason: 'live_key_refused_outside_production' })
  })

  it('allows test mode outside production', () => {
    assert.deepEqual(donationAvailability({ VERCEL_ENV: 'preview', STRIPE_SECRET_KEY: testKey }), { enabled: true, mode: 'test' })
  })

  it('keeps production closed with a test key (the current production configuration)', () => {
    assert.deepEqual(donationAvailability({ VERCEL_ENV: 'production', STRIPE_SECRET_KEY: testKey, STRIPE_WEBHOOK_SECRET: 'x', DONATIONS_ENABLED: 'true' }), { enabled: false, reason: 'live_credentials_missing' })
  })

  it('keeps production closed until the live webhook secret and activation flag are both set', () => {
    const base = { VERCEL_ENV: 'production', STRIPE_SECRET_KEY: liveKey }
    assert.equal(donationAvailability(base).enabled, false)
    assert.equal(donationAvailability({ ...base, STRIPE_WEBHOOK_SECRET_LIVE: 'whsec' }).enabled, false)
    assert.equal(donationAvailability({ ...base, DONATIONS_ENABLED: 'true' }).enabled, false)
    assert.deepEqual(donationAvailability({ ...base, STRIPE_WEBHOOK_SECRET_LIVE: 'whsec', DONATIONS_ENABLED: 'true' }), { enabled: true, mode: 'live' })
  })
})

describe('Financial reporting accuracy', () => {
  it('counts only live paid gifts and partially refunded gifts with funds remaining', () => {
    assert.equal(countsAsRevenue({ status: 'paid', livemode: true, amount: 100 }), true)
    assert.equal(countsAsRevenue({ status: 'paid', livemode: false, amount: 100 }), false)
    assert.equal(countsAsRevenue({ status: 'paid', livemode: null, amount: 100 }), false)
    assert.equal(countsAsRevenue({ status: 'pending', livemode: true, amount: 100 }), false)
    assert.equal(countsAsRevenue({ status: 'refunded', livemode: true, amount: 5000 }), false)
    assert.equal(countsAsRevenue({ status: 'partially_refunded', livemode: true, amount: 5000, amountRefunded: 1000 }), true)
    assert.equal(countsAsRevenue({ status: 'partially_refunded', livemode: true, amount: 5000, amountRefunded: null }), false)
    assert.equal(countsAsRevenue({ status: 'partially_refunded', livemode: true, amount: 5000, amountRefunded: 5000 }), false)
  })

  it('reproduces the 12 historical production rows as zero revenue', () => {
    const historical = [...Array(2)].map(() => ({ status: 'paid', livemode: false, amount: 5000 })).concat([...Array(10)].map(() => ({ status: 'canceled', livemode: false, amount: 2500 })))
    assert.deepEqual(summarizeRevenue(historical), { totalCents: 0, paidCount: 0, partiallyRefundedCount: 0, excludedTestCount: 12, unclassifiedCount: 0 })
  })

  it('sums received amounts for live paid gifts and reports exclusions', () => {
    const summary = summarizeRevenue([
      { status: 'paid', livemode: true, amount: 5000, amountReceived: 5000 },
      { status: 'paid', livemode: true, amount: 2500, amountReceived: null },
      { status: 'partially_refunded', livemode: true, amount: 5000, amountReceived: 5000, amountRefunded: 1500 },
      { status: 'paid', livemode: false, amount: 9900 },
      { status: 'paid', livemode: null, amount: 1000 },
      { status: 'partially_refunded', livemode: true, amount: 3000, amountReceived: 3000, amountRefunded: null },
    ])
    assert.deepEqual(summary, { totalCents: 11000, paidCount: 2, partiallyRefundedCount: 1, excludedTestCount: 1, unclassifiedCount: 2 })
  })

  it('subtracts partial refunds from confirmed live revenue', () => {
    const summary = summarizeRevenue([
      { status: 'paid', livemode: true, amount: 5000, amountReceived: 5000, amountRefunded: 0 },
      { status: 'partially_refunded', livemode: true, amount: 8000, amountReceived: 8000, amountRefunded: 3000 },
      { status: 'refunded', livemode: true, amount: 4000, amountReceived: 4000, amountRefunded: 4000 },
    ])
    assert.deepEqual(summary, { totalCents: 10000, paidCount: 1, partiallyRefundedCount: 1, excludedTestCount: 0, unclassifiedCount: 0 })
  })

  it('never marks a session paid when the amount or currency differs from the recorded intent', () => {
    const session = { status: 'complete', payment_status: 'paid', amount_total: 100, currency: 'usd' } as Stripe.Checkout.Session
    assert.equal(statusFromCheckoutSession(session, { amount: 5000, currency: 'usd' }).status, 'review')
    assert.equal(statusFromCheckoutSession({ ...session, amount_total: 5000, currency: 'eur' } as Stripe.Checkout.Session, { amount: 5000, currency: 'usd' }).status, 'review')
    assert.equal(statusFromCheckoutSession({ ...session, amount_total: 5000 } as Stripe.Checkout.Session, { amount: 5000, currency: 'usd' }).status, 'paid')
  })
})
