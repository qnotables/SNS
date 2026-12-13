import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { evaluateRateLimit } from '../../lib/rate-limit-core'
import { generateToken, hashToken, isWellFormedToken, tokenLifetimes } from '../../lib/token-crypto'
import { authSecretForEnvironment, databaseUrlForEnvironment } from '../../lib/runtime-config'
import { resolveTargetDatabase } from '../../scripts/target-database'
import { createCmsEditorSession, createCmsEditorTicket, verifyCmsEditorToken } from '../../lib/cms-editor-token'

describe('Runtime database and auth credential isolation', () => {
  it('uses only Production database and auth secrets in Production', () => {
    assert.equal(databaseUrlForEnvironment({ VERCEL_ENV: 'production', DATABASE_URL: 'postgres://prod' }), 'postgres://prod')
    assert.equal(authSecretForEnvironment({ VERCEL_ENV: 'production', BETTER_AUTH_SECRET: 'prod-secret', SNS_AUTH_SECRET: 'dev-secret' }), 'prod-secret')
  })

  it('prefers the DML-only SNS URL for production app data and keeps DATABASE_URL for migrations', () => {
    const env = { VERCEL_ENV: 'production', DATABASE_URL: 'postgres://owner@prod.example/db', SNS_DATABASE_URL: 'postgres://app@prod.example/db' }
    assert.equal(databaseUrlForEnvironment(env), env.SNS_DATABASE_URL)
    assert.equal(resolveTargetDatabase(['--production'], { purpose: 'data', env }).url, env.SNS_DATABASE_URL)
    assert.equal(resolveTargetDatabase(['--production'], { purpose: 'migrate', env }).url, env.DATABASE_URL)
    assert.equal(resolveTargetDatabase(['--production'], { purpose: 'data', env: { VERCEL_ENV: 'production', DATABASE_URL: env.DATABASE_URL } }).url, env.DATABASE_URL)
  })

  it('uses only SNS database and auth values outside Production', () => {
    for (const VERCEL_ENV of ['preview', 'development', undefined]) {
      assert.equal(databaseUrlForEnvironment({ VERCEL_ENV, DATABASE_URL: 'postgres://prod', SNS_DATABASE_URL: 'postgres://isolated' }), 'postgres://isolated')
      assert.equal(authSecretForEnvironment({ VERCEL_ENV, BETTER_AUTH_SECRET: 'prod-secret', SNS_AUTH_SECRET: 'isolated-secret' }), 'isolated-secret')
    }
  })

  it('fails closed when an environment-specific value is missing', () => {
    assert.throws(() => databaseUrlForEnvironment({ VERCEL_ENV: 'preview', DATABASE_URL: 'postgres://prod' }), /SNS_DATABASE_URL is required/)
    assert.throws(() => authSecretForEnvironment({ VERCEL_ENV: 'development', BETTER_AUTH_SECRET: 'prod-secret' }), /SNS_AUTH_SECRET is required/)
    assert.throws(() => databaseUrlForEnvironment({ VERCEL_ENV: 'production' }), /DATABASE_URL is required/)
    assert.throws(() => authSecretForEnvironment({ VERCEL_ENV: 'production', SNS_AUTH_SECRET: 'dev-secret' }), /BETTER_AUTH_SECRET is required/)
    assert.throws(() => resolveTargetDatabase(['--production'], { purpose: 'migrate', env: { VERCEL_ENV: 'production', SNS_DATABASE_URL: 'postgres://app' } }), /DATABASE_URL is not set/)
    assert.throws(() => databaseUrlForEnvironment({ VERCEL_ENV: 'staging', SNS_DATABASE_URL: 'postgres://isolated' }), /Unsupported VERCEL_ENV/)
  })
})

describe('CMS editor access tickets', () => {
  it('allows only editor roles with short-lived, signed tickets', () => {
    const secret = 'test-only-cms-secret'
    const ticket = createCmsEditorTicket({ userId: 'editor-1', role: 'editor' }, secret, 1_000_000)
    const claims = verifyCmsEditorToken(ticket, secret, 'ticket', 1_000_001)
    assert.equal(claims?.subject, 'editor-1')
    assert.equal(claims?.role, 'editor')
    assert.equal(verifyCmsEditorToken(ticket, secret, 'ticket', 1_301_000), null)
    assert.equal(verifyCmsEditorToken(`${ticket}x`, secret, 'ticket', 1_000_001), null)
    assert.throws(() => createCmsEditorTicket({ userId: 'finance-1', role: 'finance' }, secret, 1_000_000), /owner or editor/)
  })

  it('exchanges a valid ticket for a finite session token', () => {
    const secret = 'test-only-cms-secret'
    const ticket = createCmsEditorTicket({ userId: 'owner-1', role: 'owner' }, secret, 1_000_000)
    const claims = verifyCmsEditorToken(ticket, secret, 'ticket', 1_000_001)
    assert.ok(claims)
    const session = createCmsEditorSession(claims, secret, 1_000_001)
    assert.equal(verifyCmsEditorToken(session, secret, 'session', 1_000_002)?.subject, 'owner-1')
    assert.equal(verifyCmsEditorToken(session, secret, 'session', 1_902_000), null)
  })
})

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
