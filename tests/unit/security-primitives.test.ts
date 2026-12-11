import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { evaluateRateLimit } from '../../lib/rate-limit-core'
import { generateToken, hashToken, isWellFormedToken, tokenLifetimes } from '../../lib/token-crypto'

describe('Verification tokens', () => {
  it('are 256-bit, URL-safe, and unique', () => {
    const tokens = new Set([...Array(200)].map(() => generateToken()))
    assert.equal(tokens.size, 200)
    for (const token of tokens) assert.ok(isWellFormedToken(token))
  })

  it('are stored only as a SHA-256 hash that differs from the token', () => {
    const token = generateToken()
    const hash = hashToken(token)
    assert.match(hash, /^[0-9a-f]{64}$/)
    assert.notEqual(hash, token)
    assert.equal(hashToken(token), hash)
  })

  it('reject malformed input before any database lookup', () => {
    for (const value of [undefined, null, '', 'short', 'x'.repeat(44), "' or 1=1 --", 42]) assert.equal(isWellFormedToken(value), false)
  })

  it('expire quickly for email verification and within days for invitations', () => {
    assert.equal(tokenLifetimes.verify_email, 30)
    assert.ok(tokenLifetimes.invite <= 72 * 60)
  })
})

describe('Rate limiter database failures', () => {
  const failing = async (): Promise<number> => { throw new Error('connection refused') }

  it('fails closed for sensitive endpoints', async () => {
    assert.equal(await evaluateRateLimit(failing, 5, 'closed'), false)
  })

  it('fails open only where blocking would stop a veteran asking for help', async () => {
    assert.equal(await evaluateRateLimit(failing, 5, 'open'), true)
  })

  it('enforces the limit when the store is healthy', async () => {
    assert.equal(await evaluateRateLimit(async () => 5, 5, 'closed'), true)
    assert.equal(await evaluateRateLimit(async () => 6, 5, 'closed'), false)
    assert.equal(await evaluateRateLimit(async () => 6, 5, 'open'), false)
  })
})
