// Thin client to messaging-service `POST /messages {template, variables, to, channel}`.
// Collapses the ~40 `send*Email|SMS|WhatsApp` wrappers that each used to inline their body.
// Wrappers keep their public shape so callers don't change; they now one-line into here.

import { messagingTenant, serviceToken } from '@/lib/messaging/library'
import { FLAGSHIP_TENANT_ID } from '@/lib/payments/wallet'
import { currentReplyScope, recordScopedSend } from '@/lib/replies/scope'
import { resilientFetch } from '@jeffi/resilience'
import { createFormatters, type Formatters, type Translate } from '@jeffi/i18n'
import { getTranslator } from '@jeffi/i18n/load'
import { recipientLocale } from '@/lib/messaging/recipient-locale'
import { INDIA_REGION } from '@/lib/region/store-region'
import { getStoreRegion } from '@/lib/region/store-region-server'
import type { SenderAudience } from '@/lib/messaging/audiences'
import { reachesAbroad } from '@/lib/messaging/abroad'
import { viaOpen, viaOpenVars } from '@/lib/admin/open-link'

const MESSAGING_URL = (process.env.MESSAGING_URL || 'http://localhost:3101').replace(/\/$/, '')

type Channel = 'email' | 'sms' | 'whatsapp'

export interface SendByTemplateInput {
  channel: Channel
  slug: string
  to: string
  variables?: Record<string, unknown>
  subject?: string
  reference?: string
  /** A language chosen for this send; without it sms / whatsapp use the recipient's saved one. */
  locale?: string
  /** The recipient's users row, when known (else the phone finds the account). */
  recipientId?: string | null
  /** Words that code puts into variables (a missing name, a date), written for a non-English variant. */
  localize?: (t: Translate, f: Formatters) => Record<string, string | number>
  /** Sent and billed as the platform, outside the store's switches (an admin's OTP, which a store with an empty wallet must still get). */
  asPlatform?: boolean
  /** sms/whatsapp: which of the store's numbers sends it (customer default; admin = staff; ecom = flagship owner portal;
   *  inbox = the store's own Conversations > WhatsApp number, for its chats). */
  audience?: SenderAudience
  /** With asPlatform: send from this store's numbers (the audience's, else its customer number), else the platform's. */
  senderTenant?: string | null
  /** whatsapp: the destination of the template's URL button; messaging-service fills its link code. */
  buttonUrl?: string
  /** whatsapp, Meta number: the file a document / image header template carries (uploaded to Meta per send), and a document's file name. */
  mediaUrl?: string
  mediaFilename?: string
  /** whatsapp: refused (not_utility) unless the template is a Meta utility one. */
  requireUtility?: boolean
}

export interface SendResult {
  id?: string
  status: string
  error?: string
  /** messaging-service's refusal code, e.g. template_not_approved. */
  code?: string
  /** The provider's own message id (Twilio SID / WhatsApp message id). */
  providerSid?: string | null
  body?: string
  /** The language that went out: record it on the log row. */
  locale?: string | null
}

export async function brandFields(channel: Channel): Promise<{ brand?: string; kicker?: string; footer_contact?: string; footer_address?: string; accent?: string }> {
  if (channel !== 'email') return {}
  try {
    const { currentBrandNameAsync, storeAddressLine, storeContactLine, storeMailTheme } = await import('@/lib/catalog/brand')
    const [brand, footer_contact, address, theme] = await Promise.all([currentBrandNameAsync(), storeContactLine(), storeAddressLine(), storeMailTheme()])
    return {
      brand,
      kicker: 'Notifications',
      footer_contact: footer_contact || undefined,
      // The store's address heads the footer, as in the mails the store apps build themselves.
      footer_address: address.slice(0, 500) || undefined,
      accent: /^#[0-9a-f]{6}$/i.test(theme.accent) ? theme.accent : undefined,
    }
  } catch { return {} }
}

// Site Controls' SMS / WhatsApp switches, or a store abroad's own number; messaging-service enforces them too.
async function channelOn(channel: Channel, to: string): Promise<boolean> {
  if (channel === 'email') return true
  try {
    const { getFeatureFlags } = await import('@/lib/catalog/site-controls')
    const flags = await getFeatureFlags()
    return (channel === 'sms' ? flags.smsEnabled : flags.whatsappEnabled) || (await reachesAbroad(channel, to))
  } catch {
    return process.env[channel === 'sms' ? 'SMS_DISABLED' : 'WHATSAPP_DISABLED'] !== 'true'
  }
}

// The platform's own sends format as India; a store's, in its currency, time zone and country.
async function sendFormats(locale: string, asPlatform?: boolean): Promise<Formatters> {
  const region = asPlatform ? INDIA_REGION : await getStoreRegion().catch(() => INDIA_REGION)
  return createFormatters(locale, { currency: region.currency, timeZone: region.timeZone, country: region.country })
}

export async function sendByTemplate(i: SendByTemplateInput): Promise<SendResult> {
  if (!i.asPlatform && !(await channelOn(i.channel, i.to))) return { status: 'skipped', error: 'channel_disabled' }
  const tenant = i.asPlatform ? { tenantId: FLAGSHIP_TENANT_ID, slug: 'platform' } : await messagingTenant()
  const senderTenant = i.asPlatform && i.channel !== 'email' ? i.senderTenant ?? undefined : undefined
  const extra = await brandFields(i.channel)
  const locale = i.channel === 'email'
    ? i.locale
    : await recipientLocale({ override: i.locale, userId: i.recipientId, phone: i.to, audience: i.audience === 'admin' || i.audience === 'ecom' ? i.audience : 'customer', platform: i.asPlatform && i.audience !== 'admin' })
  const localized = i.channel !== 'email' && i.localize && locale && locale !== 'en'
    ? i.localize(await getTranslator(locale, 'messaging'), await sendFormats(locale, i.asPlatform))
    : undefined
  // Links into the admin open in an admin already open; an SMS keeps its links, as a longer one can cost a part more.
  const linked = i.channel !== 'sms'
  const body = {
    channel: i.channel,
    to: i.to,
    template: i.slug,
    variables: linked ? viaOpenVars(i.variables ?? {}) : i.variables ?? {},
    subject: i.subject,
    reference: i.reference,
    locale,
    localized_variables: linked ? viaOpenVars(localized) : localized,
    audience: i.channel === 'email' ? undefined : i.audience,
    button_url: i.channel === 'whatsapp' ? i.buttonUrl && viaOpen(i.buttonUrl) : undefined,
    media_url: i.channel === 'whatsapp' ? i.mediaUrl : undefined,
    media_filename: i.channel === 'whatsapp' ? i.mediaFilename : undefined,
    requireUtility: i.channel === 'whatsapp' ? i.requireUtility : undefined,
    // Inside a reply scope the customer's email reply comes back to the record that asked.
    reply_to: i.channel === 'email' ? currentReplyScope()?.replyTo : undefined,
    ...extra,
  }
  try {
    const res = await resilientFetch('messaging', `${MESSAGING_URL}/messages`, {
      method: 'POST',
      headers: { authorization: `Bearer ${serviceToken(tenant.tenantId, tenant.slug, senderTenant)}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) return { status: 'failed', error: data?.message || data?.error || `HTTP ${res.status}`, code: data?.error }
    if (data.provider_ref && data.status !== 'failed') {
      if (i.channel === 'email') {
        const ref = String(data.provider_ref)
        await recordScopedSend({ channel: 'email', emailMessageIds: [ref.includes('@') ? ref : `${ref}@email.amazonses.com`] })
      } else await recordScopedSend({ channel: i.channel, providerSid: data.provider_ref })
    }
    return { id: data.id, status: data.status ?? 'sent', providerSid: data.provider_ref ?? null, body: data.body, locale: data.locale ?? null }
  } catch (e: any) {
    return { status: 'failed', error: e?.message || 'network error' }
  }
}
