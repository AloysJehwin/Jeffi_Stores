import * as wallet from '@jeffi/wallet'
import { processingFeeInr } from '@jeffi/pricing'
import type { Channel } from '@jeffi/api-contracts'
import { db } from '../db.js'
import { sendEmail } from '../providers/email.js'
import { sendSms, sendWhatsApp } from '../providers/twilio.js'
import * as aws from '../providers/aws.js'
import * as meta from '../providers/meta.js'
import { messagingProvider } from '../providers/policy.js'
import type { SenderAudience, TenantSender } from '../providers/senders.js'
import type { Space } from '../templates-v2.js'
import { shellIn, wrapEmail } from '../mail-shell.js'

// The provider call and what it writes, shared by sendMessage and the retry worker.

/** A composed, priced and debited message. Plain data, since the retry queue stores it; never credentials. */
export interface SendJob {
  id: string
  tenantId: string
  /** Whose wallet was debited. */
  payer: string
  channel: Channel
  to: string
  from: string | null
  template?: string
  subject: string | null
  body: string
  preheader: string | null
  layout: 'store' | 'none'
  brand?: string
  kicker?: string
  /** The language the template went out in. */
  lang?: string | null
  footerContact?: string
  footerAddress?: string
  accent?: string
  replyTo?: string
  inReplyTo?: string
  bulk: boolean
  providerRef?: string
  dlt: { templateId?: string; header?: string; messageType: 'TRANSACTIONAL' | 'PROMOTIONAL' }
  variables: Record<string, string>
  waHeader?: string
  metaHeader?: { url: string; filename?: string }
  space?: Space
  audience: SenderAudience
  priceInr: number
  priceProvider: string
  internal?: boolean
  charged: boolean
  mediaHosted: boolean
  /** The store's country, for a number written without its calling code. Older queued jobs have none: India. */
  country?: string
}

export interface Sent {
  provider: string
  ref: string
}

export async function callProvider(job: SendJob, sender: TenantSender | null): Promise<Sent> {
  const { id, to, body, template, providerRef, variables, dlt, country } = job
  if (job.channel === 'email') {
    // layout 'none': the template's HTML exactly as written, no store header/footer.
    const html = job.layout === 'none' ? body : wrapEmail(body, { brand: job.brand, footerContact: job.footerContact, footerAddress: job.footerAddress, accent: job.accent, replyHint: !!job.replyTo, preheader: job.preheader, ...(await shellIn(job.lang, job.kicker)) })
    const ref = await sendEmail({ to, from: job.from!, subject: job.subject!, html, replyTo: job.replyTo, inReplyTo: job.inReplyTo, bulk: job.bulk })
    return { provider: 'ses', ref }
  }
  // The store's own sender names its provider; else the tenant's provider policy decides, and a tenant on
  // AWS never falls back to Twilio.
  const provider = sender?.provider ?? await messagingProvider(job.tenantId, job.channel)
  if (job.channel === 'sms') {
    const ref = provider === 'aws' ? await aws.sendSms({ to, body, messageId: id, tenantId: job.tenantId, dltTemplateId: dlt.templateId, dltHeader: dlt.header, messageType: dlt.messageType, templateSlug: template, country }, sender ?? undefined) : await sendSms({ to, body, messageId: id, country }, sender ?? undefined)
    return { provider, ref }
  }
  const ref = provider === 'meta'
    ? await meta.sendWhatsApp({ to, body, contentSid: providerRef, variables, messageId: id, header: job.metaHeader, country }, sender ?? undefined)
    : provider === 'aws'
    ? await aws.sendWhatsApp({ to, body, contentSid: providerRef, variables, messageId: id, headerUrl: job.waHeader, country }, sender ?? undefined)
    : await sendWhatsApp({ to, body, contentSid: providerRef, variables, messageId: id, country }, sender ?? undefined)
  return { provider, ref }
}

export async function markSent(job: SendJob, sender: TenantSender | null, sent: Sent): Promise<void> {
  // metadata.sender.own marks a send from a sender row, not the platform default; `tenant` names the row's owner
  // when it is another tenant's (the platform's ecom number, a store's for its staff code).
  const senderMeta = sender && { own: true, provider: sender.provider, audience: sender.audience, ...(sender.tenantId !== job.tenantId ? { tenant: sender.tenantId } : {}) }
  await db.query(
    `UPDATE messages SET status='sent', provider=$2, provider_ref=$3, charged_inr=$4, metadata=COALESCE(metadata,'{}'::jsonb) || $5::jsonb, updated_at=now() WHERE id=$1`,
    [job.id, sent.provider, sent.ref, job.charged ? job.priceInr : 0, JSON.stringify(senderMeta ? { sender: senderMeta } : {})]
  )
  await db.query(`INSERT INTO message_events (message_id, event) VALUES ($1,'sent')`, [job.id])
}

export async function markFailed(job: SendJob, e: any): Promise<void> {
  const { id, payer } = job
  if (e instanceof aws.PromoHeaderMissingError) {
    // Nothing was sent: full refund, skipped and logged (template slug only, no number).
    await wallet.trueUp({ tenantId: payer, amountInr: 0, externalRef: `pub:${id}`, note: 'refund: promotional SMS has no promotional DLT header' })
    if (job.mediaHosted) await wallet.trueUp({ tenantId: payer, amountInr: 0, externalRef: `media:${id}`, note: 'refund: media for a skipped send' })
    await db.query(`UPDATE messages SET status='skipped', error=$2, charged_inr=0, updated_at=now() WHERE id=$1`, [id, 'promotional_header_missing'])
    await db.query(`INSERT INTO message_events (message_id, event, payload) VALUES ($1,'skipped',$2)`, [id, { reason: 'promotional_header_missing' }])
    console.warn(JSON.stringify({ level: 'warn', msg: 'sms_promotional_header_missing', template_slug: job.template ?? null }))
    return
  }
  // Provider failed: refund the price minus the non-refundable processing fee (P2); media is fully refunded.
  const fee = processingFeeInr(job.channel, job.internal, job.priceProvider)
  await wallet.trueUp({ tenantId: payer, amountInr: fee, externalRef: `pub:${id}`, note: `refund: ${job.channel} failed` })
  if (job.mediaHosted) await wallet.trueUp({ tenantId: payer, amountInr: 0, externalRef: `media:${id}`, note: 'refund: media for a failed send' })
  await db.query(`UPDATE messages SET status='failed', error=$2, charged_inr=$3, updated_at=now() WHERE id=$1`, [id, String(e?.message ?? e).slice(0, 500), job.charged ? fee : 0])
  await db.query(`INSERT INTO message_events (message_id, event, payload) VALUES ($1,'failed',$2)`, [id, { error: String(e?.message ?? e) }])
  if (fee > 0 && job.charged) console.log(`processing fee kept: ₹${fee.toFixed(2)} on ${id}`)
}
