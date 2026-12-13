'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'

async function postJson(url: string, body: unknown) {
  const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const data = (await response.json().catch(() => ({}))) as { error?: string }
  return { ok: response.ok, error: data.error }
}

const buttonClass = 'w-full bg-navy px-5 py-4 text-sm font-bold uppercase tracking-[0.12em] text-cream hover:bg-navy/90 disabled:opacity-60'
const alertClass = 'border border-red/30 bg-red/5 p-3 text-sm leading-6 text-red'

export function AcceptInviteForm({ token, email }: { token: string; email: string }) {
  const router = useRouter()
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    if (data.get('password') !== data.get('confirm')) { setError('The passwords do not match.'); return }
    setPending(true)
    setError('')
    const result = await postJson('/api/staff/accept-invite', { token, name: data.get('name'), password: data.get('password') })
    setPending(false)
    if (!result.ok) { setError(result.error || 'We could not create your account.'); return }
    router.push('/sign-in?invited=1')
  }

  return <form onSubmit={submit} className="flex flex-col gap-5 border border-navy/15 bg-cream p-6 sm:p-8">
    <div><span className="field-label">Email</span><p className="text-base font-semibold text-navy">{email}</p></div>
    <div><label htmlFor="name" className="field-label">Full name</label><input id="name" name="name" className="field-control" autoComplete="name" maxLength={120} required /></div>
    <div><label htmlFor="password" className="field-label">Password</label><input id="password" name="password" type="password" minLength={12} maxLength={128} className="field-control" autoComplete="new-password" aria-describedby="password-hint" required /><p id="password-hint" className="mt-2 text-sm text-charcoal/70">At least 12 characters. A passphrase of several words works well.</p></div>
    <div><label htmlFor="confirm" className="field-label">Confirm password</label><input id="confirm" name="confirm" type="password" minLength={12} maxLength={128} className="field-control" autoComplete="new-password" required /></div>
    {error && <p role="alert" className={alertClass}>{error}</p>}
    <button type="submit" disabled={pending} className={buttonClass}>{pending ? 'Creating account…' : 'Create staff account'}</button>
  </form>
}

export function ConfirmEmailForm({ token }: { token: string }) {
  const router = useRouter()
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)

  async function confirm() {
    setPending(true)
    setError('')
    const result = await postJson('/api/staff/verification/confirm', { token })
    setPending(false)
    if (!result.ok) { setError(result.error || 'We could not verify this link.'); return }
    router.push('/admin')
    router.refresh()
  }

  return <div className="flex flex-col gap-5 border border-navy/15 bg-cream p-6 sm:p-8">
    <p className="text-base leading-7 text-charcoal">Select the button below to confirm this email address belongs to you.</p>
    {error && <p role="alert" className={alertClass}>{error}</p>}
    <button type="button" onClick={confirm} disabled={pending} className={buttonClass}>{pending ? 'Confirming…' : 'Confirm my email'}</button>
  </div>
}

export function SendVerificationButton({ email }: { email: string }) {
  const [status, setStatus] = useState<{ tone: 'idle' | 'sent' | 'error'; message: string }>({ tone: 'idle', message: '' })
  const [pending, setPending] = useState(false)

  async function send() {
    setPending(true)
    const result = await postJson('/api/staff/verification/send', {})
    setPending(false)
    setStatus(result.ok ? { tone: 'sent', message: `We sent a one-time link to ${email}. It expires in 30 minutes.` } : { tone: 'error', message: result.error || 'We could not send the email.' })
  }

  return <div className="flex flex-col gap-5 border border-navy/15 bg-cream p-6 sm:p-8">
    <p className="text-base leading-7 text-charcoal">Your account is signed in, but staff tools stay locked until you confirm you control <strong className="font-semibold text-navy">{email}</strong>.</p>
    <button type="button" onClick={send} disabled={pending} className={buttonClass}>{pending ? 'Sending…' : status.tone === 'sent' ? 'Send another link' : 'Email me a verification link'}</button>
    <p role="status" className={status.tone === 'error' ? alertClass : 'text-sm leading-6 text-charcoal/80'}>{status.message}</p>
  </div>
}
