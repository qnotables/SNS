// Integration tests against a running dev server and the isolated Neon dev branch.
// Run with: pnpm test:integration   (requires `pnpm dev` and SNS_DATABASE_URL;
// DATABASE_URL is optional and enables the production-host rejection check.)
// No secret, token, or connection string is ever printed.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { after, before, describe, it } from 'node:test'
import pg from 'pg'
import Stripe from 'stripe'

const BASE = process.env.SNS_TEST_BASE_URL ?? 'http://localhost:3000'
const appUrl = process.env.SNS_DATABASE_URL ?? ''
const prodUrl = process.env.DATABASE_URL ?? ''
const RUN = `qa${Date.now().toString(36)}`
const emails = { finance: `${RUN}-finance@example.com`, second: `${RUN}-second@example.com`, expired: `${RUN}-expired@example.com`, outsider: `${RUN}-outsider@example.com`, editor: `${RUN}-editor@example.com` }
const password = `Qa-${RUN}-passphrase-long`
const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase()
let db: pg.Client
let createdAdmin = false
const testIpPrefix = `198.51.${Math.floor(Math.random() * 255)}`
let testIpCounter = 1

const json = (body: unknown, cookie?: string, extraHeaders: Record<string, string> = {}) => {
  const testIp = `${testIpPrefix}.${testIpCounter++}`
  return {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: BASE, 'x-real-ip': testIp, 'x-forwarded-for': testIp, ...(cookie ? { cookie } : {}), ...extraHeaders },
    body: JSON.stringify(body),
  }
}
const cookiesFrom = (response: Response) => response.headers.getSetCookie().map((cookie) => cookie.split(';')[0]).join('; ')
const get = (path: string, cookie?: string) => fetch(`${BASE}${path}`, { redirect: 'manual', headers: cookie ? { cookie } : {} })

function cli(...args: string[]) {
  const result = spawnSync('node_modules/.bin/tsx', ['scripts/grant-staff.ts', ...args, `--base-url=${BASE}`], { env: { ...process.env, NODE_NO_WARNINGS: '1' }, encoding: 'utf8' })
  assert.equal(result.status, 0, `grant-staff failed: ${result.stderr}`)
  assert.doesNotMatch(result.stdout + result.stderr, /token=/, 'CLI output must never contain a token')
}

async function latestToken(email: string, purpose: string) {
  const { rows } = await db.query(`select text_body from mail_outbox where to_email = $1 and purpose = $2 order by created_at desc limit 1`, [email, purpose])
  const token = rows[0]?.text_body.match(/token=([A-Za-z0-9_-]{43})/)?.[1]
  assert.ok(token, `expected a ${purpose} message in mail_outbox`)
  return token as string
}

async function signIn(email: string) {
  const response = await fetch(`${BASE}/api/auth/sign-in/email`, json({ email, password }))
  assert.equal(response.status, 200, 'sign-in should succeed')
  return cookiesFrom(response)
}

before(async () => {
  assert.ok(appUrl, 'SNS_DATABASE_URL must be set')
  if (prodUrl) assert.notEqual(new URL(appUrl).hostname, new URL(prodUrl).hostname, 'refusing to run integration tests against the production host')
  db = new pg.Client({ connectionString: appUrl })
  await db.connect()
})

after(async () => {
  const all = Object.values(emails).concat(createdAdmin && adminEmail ? [adminEmail] : [])
  await db.query(`delete from session where "userId" in (select id from "user" where lower(email) = any($1))`, [all])
  await db.query(`delete from account where "userId" in (select id from "user" where lower(email) = any($1))`, [all])
  await db.query(`delete from "user" where lower(email) = any($1)`, [all])
  await db.query(`delete from staff_members where email = any($1)`, [all])
  await db.query(`delete from staff_tokens where email = any($1)`, [all])
  await db.query(`delete from mail_outbox where to_email = any($1)`, [all])
  await db.query(`delete from donations where donor_email like $1`, [`${RUN}%`])
  await db.query(`delete from stripe_events where id like $1`, [`evt_${RUN}%`])
  await db.query(`delete from stripe_refunds where charge_id like $1`, [`ch_${RUN}%`])
  await db.end()
})

describe('Production database isolation', () => {
  it('connects as a least-privilege app role, not the owner', async () => {
    const { rows } = await db.query('select current_user as role')
    assert.notEqual(rows[0].role, 'neondb_owner')
    await assert.rejects(db.query('create table _qa_privilege_probe (x int)'), /permission denied/)
  })

  it('cannot authenticate to the production host with non-production credentials', { skip: !prodUrl }, async () => {
    const swapped = new URL(appUrl)
    swapped.hostname = new URL(prodUrl).hostname
    const client = new pg.Client({ connectionString: swapped.toString(), connectionTimeoutMillis: 8000 })
    await assert.rejects(client.connect())
    await client.end().catch(() => {})
  })
})

describe('Migration backward compatibility', () => {
  it('accepts the previous release’s donation, webhook, and inquiry SQL unchanged', async () => {
    const id = `${RUN}-legacy`
    await db.query(`insert into donations (id, stripe_session_id, donor_name, donor_email, amount, currency, donation_type, program, status) values ($1, null, 'QA', $2, 1000, 'usd', 'one-time', 'Where needed most', 'pending')`, [id, `${RUN}-legacy@example.com`])
    await db.query(`update donations set status = 'paid', stripe_payment_intent_id = null, stripe_customer_id = null, stripe_subscription_id = null, updated_at = now() where id = $1`, [id])
    const { rows } = await db.query(`select livemode from donations where id = $1`, [id])
    assert.equal(rows[0].livemode, null, 'legacy rows are unclassified and therefore never counted as revenue')
    await db.query(`select * from inquiries order by created_at desc limit 1`)
  })

  it('adds no NOT NULL column without a default to existing tables', async () => {
    const { rows } = await db.query(`select table_name, column_name from information_schema.columns where table_schema = 'public' and table_name in ('donations', 'inquiries') and is_nullable = 'NO' and column_default is null`)
    const required = rows.map((row) => `${row.table_name}.${row.column_name}`).sort()
    assert.deepEqual(required, ['donations.amount', 'donations.donation_type', 'donations.id', 'inquiries.id', 'inquiries.inquiry_type', 'inquiries.message'])
  })
})

describe('Stripe webhook test/live isolation', () => {
  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY ?? '')
  const secret = process.env.STRIPE_WEBHOOK_SECRET_TEST || process.env.STRIPE_WEBHOOK_SECRET || ''
  let n = 0
  const send = async (type: string, object: object, { livemode = false, id }: { livemode?: boolean; id?: string } = {}) => {
    const eventId = id ?? `evt_${RUN}_${n++}`
    const payload = JSON.stringify({ id: eventId, object: 'event', type, livemode, api_version: '2026-08-26.dahlia', created: Math.floor(Date.now() / 1000), data: { object } })
    const response = await fetch(`${BASE}/api/stripe/webhook`, { method: 'POST', headers: { 'stripe-signature': stripe.webhooks.generateTestHeaderString({ payload, secret }), 'content-type': 'application/json' }, body: payload })
    return { status: response.status, id: eventId }
  }
  const session = (donationId: string, extra: object = {}) => ({ id: `cs_test_${RUN}${donationId.slice(-4)}`, object: 'checkout.session', status: 'complete', payment_status: 'paid', amount_total: 5000, currency: 'usd', livemode: false, metadata: { donationId }, payment_intent: `pi_${RUN}`, customer: null, subscription: null, ...extra })
  const invoice = (donationId: string, subscriptionId: string, invoiceId: string, paymentIntentId: string, extra: object = {}) => ({
    id: invoiceId,
    object: 'invoice',
    status: 'paid',
    billing_reason: 'subscription_cycle',
    amount_due: 5000,
    amount_paid: 5000,
    currency: 'usd',
    livemode: false,
    parent: { type: 'subscription_details', subscription_details: { subscription: subscriptionId, metadata: { donationId } } },
    payments: { object: 'list', data: [{ id: `inpay_${invoiceId}`, object: 'invoice_payment', amount_paid: 5000, amount_requested: 5000, currency: 'usd', invoice: invoiceId, is_default: true, livemode: false, payment: { type: 'payment_intent', payment_intent: paymentIntentId }, status: 'paid', status_transitions: { canceled_at: null, paid_at: Math.floor(Date.now() / 1000) } }], has_more: false, url: '/v1/invoice_payments' },
    ...extra,
  })
  const charge = (chargeId: string, paymentIntentId: string, amountRefunded: number, refunded: boolean) => ({ id: chargeId, object: 'charge', livemode: false, payment_intent: paymentIntentId, amount: 5000, amount_captured: 5000, amount_refunded: amountRefunded, refunded, metadata: {} })
  const insert = async (id: string, livemode: boolean | null) =>
    db.query(`insert into donations (id, donor_name, donor_email, amount, currency, donation_type, status, livemode, amount_refunded) values ($1, 'QA', $2, 5000, 'usd', 'one-time', 'pending', $3, 0)`, [id, `${RUN}-wh@example.com`, livemode])
  const insertSubscription = async (id: string, subscriptionId: string, status = 'pending') =>
    db.query(`insert into donations (id, stripe_subscription_id, donor_name, donor_email, amount, amount_received, currency, donation_type, status, livemode, amount_refunded) values ($1, $2, 'QA', $3, 5000, 5000, 'usd', 'monthly', $4, false, 0)`, [id, subscriptionId, `${RUN}-monthly@example.com`, status])
  const row = async (id: string) => (await db.query(`select status, livemode from donations where id = $1`, [id])).rows[0]
  const invoiceRow = async (invoiceId: string) => (await db.query(`select id, status, livemode, amount_received as "amountReceived", amount_refunded as "amountRefunded", stripe_payment_intent_id as "stripePaymentIntentId" from donations where stripe_invoice_id = $1`, [invoiceId])).rows[0]

  it('rejects a live-mode event in a test-mode environment without recording it', async () => {
    await insert(`${RUN}-wh-live`, false)
    const result = await send('checkout.session.completed', session(`${RUN}-wh-live`, { livemode: true }), { livemode: true })
    assert.equal(result.status, 400)
    assert.equal((await row(`${RUN}-wh-live`)).status, 'pending')
    assert.equal((await db.query(`select 1 from stripe_events where id = $1`, [result.id])).rowCount, 0)
  })

  it('records a verified test-mode payment as paid and classified as test', async () => {
    await insert(`${RUN}-wh-test`, false)
    assert.equal((await send('checkout.session.completed', session(`${RUN}-wh-test`))).status, 200)
    assert.deepEqual(await row(`${RUN}-wh-test`), { status: 'paid', livemode: false })
  })

  it('ignores an event whose mode conflicts with the recorded donation', async () => {
    await insert(`${RUN}-wh-conflict`, true)
    assert.equal((await send('checkout.session.completed', session(`${RUN}-wh-conflict`))).status, 200)
    assert.deepEqual(await row(`${RUN}-wh-conflict`), { status: 'pending', livemode: true })
  })

  it('applies a duplicate delivery of the same event only once', async () => {
    await insert(`${RUN}-wh-dup`, false)
    const first = await send('checkout.session.completed', session(`${RUN}-wh-dup`))
    await db.query(`update donations set status = 'processing' where id = $1`, [`${RUN}-wh-dup`])
    assert.equal((await send('checkout.session.completed', session(`${RUN}-wh-dup`), { id: first.id })).status, 200)
    assert.equal((await row(`${RUN}-wh-dup`)).status, 'processing', 'replayed event must not be re-applied')
  })

  it('never moves a paid donation backwards when checkout events arrive out of order', async () => {
    await insert(`${RUN}-wh-order`, false)
    assert.equal((await send('checkout.session.async_payment_succeeded', session(`${RUN}-wh-order`))).status, 200)
    assert.equal((await row(`${RUN}-wh-order`)).status, 'paid')
    assert.equal((await send('checkout.session.completed', session(`${RUN}-wh-order`, { payment_status: 'unpaid' }))).status, 200)
    assert.equal((await row(`${RUN}-wh-order`)).status, 'paid', 'a late unpaid snapshot must not downgrade a paid gift')
    assert.equal((await send('checkout.session.expired', session(`${RUN}-wh-order`, { status: 'expired', payment_status: 'unpaid' }))).status, 200)
    assert.equal((await row(`${RUN}-wh-order`)).status, 'paid')
  })

  it('records recurring invoice payment intents and applies partial and full refunds', async () => {
    const parentId = `${RUN}-renew-parent`
    const subscriptionId = `sub_${RUN}_renew`
    const invoiceId = `in_${RUN}_renew`
    const paymentIntentId = `pi_${RUN}_renew`
    await insertSubscription(parentId, subscriptionId, 'paid')

    assert.equal((await send('invoice.paid', invoice(parentId, subscriptionId, invoiceId, paymentIntentId))).status, 200)
    let renewal = await invoiceRow(invoiceId)
    assert.equal(renewal.stripePaymentIntentId, paymentIntentId)
    assert.equal(renewal.status, 'paid')

    assert.equal((await send('charge.refunded', charge(`ch_${RUN}_renew`, paymentIntentId, 1200, false))).status, 200)
    renewal = await invoiceRow(invoiceId)
    assert.deepEqual({ status: renewal.status, amountReceived: renewal.amountReceived, amountRefunded: renewal.amountRefunded }, { status: 'partially_refunded', amountReceived: 5000, amountRefunded: 1200 })

    assert.equal((await send('invoice.payment_failed', invoice(parentId, subscriptionId, invoiceId, paymentIntentId, { status: 'open', amount_paid: 0 }))).status, 200)
    assert.equal((await invoiceRow(invoiceId)).status, 'partially_refunded', 'a late failed invoice event must not undo a paid/refunded payment')

    assert.equal((await send('charge.refunded', charge(`ch_${RUN}_renew`, paymentIntentId, 5000, true))).status, 200)
    renewal = await invoiceRow(invoiceId)
    assert.deepEqual({ status: renewal.status, amountRefunded: renewal.amountRefunded }, { status: 'refunded', amountRefunded: 5000 })
  })

  it('applies a refund delivered before the recurring invoice event', async () => {
    const parentId = `${RUN}-refund-first-parent`
    const subscriptionId = `sub_${RUN}_refund_first`
    const invoiceId = `in_${RUN}_refund_first`
    const paymentIntentId = `pi_${RUN}_refund_first`
    await insertSubscription(parentId, subscriptionId, 'paid')

    assert.equal((await send('charge.refunded', charge(`ch_${RUN}_refund_first`, paymentIntentId, 5000, true))).status, 200)
    assert.equal((await send('invoice.paid', invoice(parentId, subscriptionId, invoiceId, paymentIntentId))).status, 200)
    const renewal = await invoiceRow(invoiceId)
    assert.deepEqual({ status: renewal.status, amountRefunded: renewal.amountRefunded }, { status: 'refunded', amountRefunded: 5000 })
  })

  it('links the initial subscription invoice so its refund updates the original gift', async () => {
    const parentId = `${RUN}-initial-subscription`
    const subscriptionId = `sub_${RUN}_initial`
    const invoiceId = `in_${RUN}_initial`
    const paymentIntentId = `pi_${RUN}_initial`
    await insertSubscription(parentId, subscriptionId)

    assert.equal((await send('invoice.paid', invoice(parentId, subscriptionId, invoiceId, paymentIntentId, { billing_reason: 'subscription_create' }))).status, 200)
    assert.equal((await row(parentId)).status, 'paid')
    assert.equal((await send('charge.refunded', charge(`ch_${RUN}_initial`, paymentIntentId, 5000, true))).status, 200)
    assert.equal((await row(parentId)).status, 'refunded')
  })

  it('rejects a forged signature', async () => {
    const response = await fetch(`${BASE}/api/stripe/webhook`, { method: 'POST', headers: { 'stripe-signature': 't=1,v1=deadbeef' }, body: '{}' })
    assert.equal(response.status, 400)
  })
})

describe('Staff invitations', () => {
  let financeToken = ''

  it('blocks public sign-up for an invited email without the emailed token', async () => {
    cli(emails.finance, 'finance')
    financeToken = await latestToken(emails.finance, 'staff-invite')
    const response = await fetch(`${BASE}/api/auth/sign-up/email`, json({ email: emails.finance, password, name: 'Attacker' }))
    assert.equal(response.status, 403)
  })

  it('blocks using a valid token for a different address, without burning it', async () => {
    cli(emails.second, 'case_manager')
    for (const email of [emails.outsider, emails.second]) {
      const response = await fetch(`${BASE}/api/auth/sign-up/email`, json({ email, password, name: 'Attacker' }, undefined, { 'x-sns-invite-token': financeToken }))
      assert.equal(response.status, 403)
    }
    const page = await (await get(`/staff/accept?token=${financeToken}`)).text()
    assert.match(page, new RegExp(emails.finance.replace('.', '\\.')), 'token must remain usable by its owner')
  })

  it('creates a verified account only through the emailed token', async () => {
    const response = await fetch(`${BASE}/api/staff/accept-invite`, json({ token: financeToken, name: 'QA Finance', password }))
    assert.equal(response.status, 200)
    const { rows } = await db.query(`select "emailVerified" from "user" where lower(email) = $1`, [emails.finance])
    assert.equal(rows[0].emailVerified, true)
  })

  it('rejects reuse of a consumed invitation token', async () => {
    assert.equal((await fetch(`${BASE}/api/staff/accept-invite`, json({ token: financeToken, name: 'Again', password }))).status, 400)
  })

  it('rejects an expired invitation token', async () => {
    cli(emails.expired, 'editor')
    const token = await latestToken(emails.expired, 'staff-invite')
    await db.query(`update staff_tokens set expires_at = now() - interval '1 minute' where email = $1`, [emails.expired])
    assert.equal((await fetch(`${BASE}/api/staff/accept-invite`, json({ token, name: 'Late', password }))).status, 400)
  })

  it('invalidates an earlier invitation when a new one is issued', async () => {
    const first = await latestToken(emails.second, 'staff-invite')
    cli(emails.second, 'case_manager')
    const second = await latestToken(emails.second, 'staff-invite')
    assert.notEqual(first, second)
    assert.equal((await fetch(`${BASE}/api/staff/accept-invite`, json({ token: first, name: 'Old link', password }))).status, 400)
  })
})

describe('Email verification and administrator access', () => {
  let cookie = ''

  it('sends unverified staff to verification instead of locking them out', async () => {
    cookie = await signIn(emails.finance)
    await db.query(`update "user" set "emailVerified" = false where lower(email) = $1`, [emails.finance])
    const overview = await get('/admin', cookie)
    assert.equal(overview.status, 307)
    assert.match(overview.headers.get('location') ?? '', /\/admin\/verify-email$/)
    assert.match((await get('/admin/donations', cookie)).headers.get('location') ?? '', /\/admin\/verify-email$/)
    assert.equal((await get('/api/admin/inquiries.csv', cookie)).status, 403)
  assert.match((await get('/admin/news', cookie)).headers.get('location') ?? '', /\/admin\/verify-email$/)
  })

  it('verifies ownership with a single-use, expiring token', async () => {
    assert.equal((await fetch(`${BASE}/api/staff/verification/send`, json({}, cookie))).status, 200)
    const token = await latestToken(emails.finance, 'staff-verify-email')
    assert.equal((await fetch(`${BASE}/api/staff/verification/confirm`, json({ token: 'x'.repeat(43) }))).status, 400)
    assert.equal((await fetch(`${BASE}/api/staff/verification/confirm`, json({ token }))).status, 200)
    assert.equal((await fetch(`${BASE}/api/staff/verification/confirm`, json({ token }))).status, 400, 'reused token must fail')
    assert.equal((await get('/admin/donations', cookie)).status, 200)
    assert.match((await get('/admin/news', cookie)).headers.get('location') ?? '', /\/admin$/)
  })

  it('rejects an expired verification token', async () => {
    await db.query(`update "user" set "emailVerified" = false where lower(email) = $1`, [emails.finance])
    assert.equal((await fetch(`${BASE}/api/staff/verification/send`, json({}, cookie))).status, 200)
    const token = await latestToken(emails.finance, 'staff-verify-email')
    await db.query(`update staff_tokens set expires_at = now() - interval '1 minute' where email = $1 and purpose = 'verify_email'`, [emails.finance])
    assert.equal((await fetch(`${BASE}/api/staff/verification/confirm`, json({ token }))).status, 400)
    await db.query(`update "user" set "emailVerified" = true where lower(email) = $1`, [emails.finance])
  })

  it('allows the editor role to manage News but not private inquiries', async () => {
    cli(emails.editor, 'editor')
    const token = await latestToken(emails.editor, 'staff-invite')
    assert.equal((await fetch(`${BASE}/api/staff/accept-invite`, json({ token, name: 'QA Editor', password }))).status, 200)
    const editorCookie = await signIn(emails.editor)
    assert.equal((await get('/admin/news', editorCookie)).status, 200)
    assert.match((await get('/admin/inquiries', editorCookie)).headers.get('location') ?? '', /\/admin$/)
  })

  it('reports only live paid gifts as revenue on the finance dashboard', async () => {
    await db.query(`insert into donations (id, donor_name, donor_email, amount, amount_received, currency, donation_type, status, livemode) values
      ($1, 'QA Live', $3, 4200, 4200, 'usd', 'one-time', 'paid', true),
      ($2, 'QA Test', $3, 9900, 9900, 'usd', 'one-time', 'paid', false)`, [`${RUN}-rev-live`, `${RUN}-rev-test`, `${RUN}-rev@example.com`])
    const { rows } = await db.query(`select coalesce(sum(coalesce(amount_received, amount)), 0)::int cents from donations where status = 'paid' and livemode = true`)
    const expected = (rows[0].cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' })
    const html = await (await get('/admin/donations', cookie)).text()
    assert.match(html, new RegExp(`Confirmed live revenue.{0,200}${expected.replace('$', '\\$').replace('.', '\\.')}`))
    assert.match(await (await get('/admin/donations?mode=test', cookie)).text(), /QA Test/)
    assert.doesNotMatch(await (await get('/admin/donations?mode=live', cookie)).text(), /QA Test/)
  })

  it('keeps the bootstrap administrator’s owner access with no staff_members row', { skip: !adminEmail }, async () => {
    const exists = await db.query(`select 1 from "user" where lower(email) = $1`, [adminEmail])
    if (exists.rowCount) return
    createdAdmin = true
    cli(adminEmail!, 'owner')
    const token = await latestToken(adminEmail!, 'staff-invite')
    assert.equal((await fetch(`${BASE}/api/staff/accept-invite`, json({ token, name: 'QA Owner', password }))).status, 200)
  const ownerCookie = await signIn(adminEmail!)
  assert.equal((await get('/admin/audit', ownerCookie)).status, 200)
  assert.equal((await get('/admin/news', ownerCookie)).status, 200, 'owner can manage News & Updates')

    // Simulate the existing production administrator, whose email has never been verified.
    await db.query(`update "user" set "emailVerified" = false where lower(email) = $1`, [adminEmail])
    assert.match((await get('/admin/audit', ownerCookie)).headers.get('location') ?? '', /\/admin\/verify-email$/, 'unverified owner is redirected, not signed out')
    cli(adminEmail!, '--mark-verified', '--confirm')
    assert.equal((await get('/admin/audit', ownerCookie)).status, 200, 'break-glass verification restores access')
  })

  it('writes audit entries for invitation and verification events', async () => {
    const { rows } = await db.query(`select distinct action from audit_log where target_id = $1`, [emails.finance])
    const actions = rows.map((row) => row.action)
    for (const action of ['staff.invite', 'staff.invite.accepted', 'staff.verification.sent', 'staff.verification.confirmed']) assert.ok(actions.includes(action), `missing audit action ${action}`)
  })
})
