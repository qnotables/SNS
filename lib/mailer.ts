import 'server-only'

import { randomUUID } from 'node:crypto'
import { Resend } from 'resend'
import { db } from '@/lib/db'
import { mailOutbox } from '@/lib/db/schema'
import { deploymentEnv } from '@/lib/stripe-mode'

type TransactionalEmail = { to: string; subject: string; text: string; purpose: string }

/**
 * Production sends through Resend. Preview and Development never contact a real
 * recipient: messages are written to the mail_outbox table on the isolated dev branch.
 */
export async function sendTransactionalEmail(message: TransactionalEmail): Promise<'resend' | 'outbox'> {
  if (deploymentEnv() !== 'production') {
    await db.insert(mailOutbox).values({ id: randomUUID(), toEmail: message.to, subject: message.subject, textBody: message.text, purpose: message.purpose })
    return 'outbox'
  }

  const apiKey = process.env.RESEND_API_KEY
  const domain = process.env.RESEND_EMAIL_DOMAIN
  if (!apiKey || !domain) throw new Error('Email service is not configured.')
  const { error } = await new Resend(apiKey).emails.send(
    { from: `Shepherds Not Sheep <notifications@${domain}>`, to: [message.to], subject: message.subject, text: message.text },
    { idempotencyKey: `${message.purpose}/${randomUUID()}` },
  )
  if (error) throw new Error(`Email delivery failed: ${error.name}`)
  return 'resend'
}
