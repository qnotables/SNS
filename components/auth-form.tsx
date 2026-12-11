'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { authClient } from '@/lib/auth-client'

/** Sign-in only. Staff accounts are created exclusively through emailed invitations. */
export function AuthForm() {
  const router = useRouter()
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPending(true)
    setError('')
    const data = new FormData(event.currentTarget)
    const result = await authClient.signIn.email({ email: String(data.get('email') || ''), password: String(data.get('password') || '') })
    setPending(false)
    if (result.error) {
      setError('We could not verify those details. Please try again.')
      return
    }
    router.push('/admin')
    router.refresh()
  }

  return <form onSubmit={submit} className="flex flex-col gap-5 border border-navy/15 bg-cream p-6 shadow-[0_16px_40px_rgba(23,41,54,0.08)] sm:p-8">
    <div><label htmlFor="email" className="field-label">Email</label><input id="email" name="email" type="email" className="field-control" autoComplete="email" required /></div>
    <div><label htmlFor="password" className="field-label">Password</label><input id="password" name="password" type="password" className="field-control" autoComplete="current-password" required /></div>
    {error && <p role="alert" className="border border-red/30 bg-red/5 p-3 text-sm leading-6 text-red">{error}</p>}
    <button type="submit" disabled={pending} className="w-full bg-navy px-5 py-4 text-sm font-bold uppercase tracking-[0.12em] text-cream hover:bg-navy/90 disabled:opacity-60">{pending ? 'Please wait…' : 'Sign in'}</button>
  </form>
}
