import { getProviderPolicy } from '@/lib/providers/policy'
import { billingTenantId } from '@/lib/tenancy/tenant-context'
import { getTenantSender, PLATFORM_TENANT_ID, type MessagingChannel, type SenderAudience, type TenantSender } from '@/lib/messaging/tenant-senders'
import type { ProviderName, SmsProvider, WhatsAppProvider } from './types'
import { twilioSmsProvider, twilioWhatsAppProvider, twilioSmsProviderFor, twilioWhatsAppProviderFor } from './twilio-provider'
import { awsSmsProvider, awsWhatsAppProvider, awsSmsProviderFor, awsWhatsAppProviderFor } from './aws-provider'
import { metaWhatsAppProvider, metaWhatsAppProviderFor } from './meta-provider'
import { messagingRows } from './registry'

// Pick the SMS/WhatsApp provider for the current store. A store with its own sender (control-plane
// tenant_messaging_senders) sends from that number with its own credentials, and the row's provider wins.
// Jeffi Stores (the platform hosts) has its rows under PLATFORM_TENANT_ID; without one, the platform provider policy
// (lib/providers/policy.ts; set on the flagship Site Controls) picks the platform env's account. A store without a
// number of its own can't send: the platform env's numbers are the flagship's. A store host whose store can't be
// resolved fails closed (the channel is unconfigured), never falling back to the platform's numbers.
// A sender row that can't be decrypted also leaves the channel unconfigured.

async function ownSender(channel: MessagingChannel, audience: SenderAudience): Promise<TenantSender | 'platform' | 'none' | 'broken'> {
  let tid: string
  try {
    tid = await billingTenantId()
  } catch (e) {
    console.warn(`[messaging] ${channel} sender unavailable, no tenant: ${(e as Error)?.message}`)
    return 'broken'
  }
  try {
    // The inbox and Team WhatsApp numbers are their own; with none bound their chats have nothing to send from.
    return (await getTenantSender(tid, channel, audience)) ?? (tid === PLATFORM_TENANT_ID && audience !== 'inbox' && audience !== 'team' ? 'platform' : 'none')
  } catch (e) {
    console.warn(`[messaging] ${channel} sender unavailable: ${(e as Error)?.message}`)
    return 'broken'
  }
}

// The platform's chosen provider is honoured while it is configured; else the other one if THAT is (logged once per
// process per channel). A store's own sender row never comes through here: its credentials belong to its provider.
const warned = new Set<string>()
function withFallback<T extends SmsProvider | WhatsAppProvider>(channel: MessagingChannel, chosen: T, other: T): T {
  if (chosen.configured || !other.configured) return chosen
  const key = `${channel}:${chosen.name}`
  if (!warned.has(key)) {
    warned.add(key)
    console.warn(`[messaging] ${channel} is set to ${chosen.name} but it isn't configured; sending through ${other.name} instead`)
  }
  return other
}

const unavailable = (name: ProviderName, why: string): SmsProvider & WhatsAppProvider => {
  const fail = async (): Promise<never> => { throw new Error(why) }
  return { configured: false, name, from: '', sendText: fail, sendTemplate: fail, sendMedia: fail, sendReaction: fail, markRead: async () => {}, downloadMedia: fail }
}

/** `audience` picks which of the store's numbers sends: customer (default), admin (staff) or ecom (flagship owner portal). */
export async function getSmsProvider(audience: SenderAudience = 'customer'): Promise<SmsProvider> {
  const own = await ownSender('sms', audience)
  if (own === 'broken') return unavailable('twilio', 'SMS sender credentials unavailable')
  if (own === 'none') return unavailable('twilio', 'This store has no SMS number yet')
  if (own !== 'platform') return own.provider === 'aws' ? awsSmsProviderFor(own) : twilioSmsProviderFor(own)
  return platformSms()
}

async function platformSms(): Promise<SmsProvider> {
  try {
    const chosen = (await getProviderPolicy()).smsProvider === 'aws' ? 'aws' : 'twilio'
    return await registryPick('sms', chosen, { twilio: twilioSmsProvider, aws: awsSmsProvider })
  } catch {
    return twilioSmsProvider
  }
}

const FALLBACK: Record<ProviderName, ProviderName> = { twilio: 'aws', aws: 'twilio', meta: 'twilio' }

// The chosen platform account, then the others by registry priority; a switched-off one is skipped and the first
// configured wins. Without registry rows: the chosen one, else its one coded fallback.
async function registryPick<T extends SmsProvider | WhatsAppProvider>(channel: MessagingChannel, chosen: ProviderName, all: Partial<Record<ProviderName, T>>): Promise<T> {
  const rows = await messagingRows(channel).catch(() => [])
  if (!rows.length) return withFallback(channel, all[chosen] as T, all[FALLBACK[chosen]] as T)
  const off = new Set(rows.filter(r => !r.enabled).map(r => r.slug))
  const ranked = rows.map(r => r.slug).filter((s): s is ProviderName => s in all)
  const order = [chosen, ...ranked, ...(Object.keys(all) as ProviderName[])].filter((s, i, a) => a.indexOf(s) === i && !off.has(s) && all[s])
  if (!order.length) return unavailable(chosen, `${channel === 'sms' ? 'SMS' : 'WhatsApp'} is switched off in the provider registry`) as T
  const first = all[order[0]] as T
  const ready = order.map(s => all[s] as T).find(p => p.configured)
  if (!ready || ready === first) return first
  const key = `${channel}:${first.name}`
  if (!warned.has(key)) {
    warned.add(key)
    console.warn(`[messaging] ${channel} is set to ${first.name} but it isn't configured; sending through ${ready.name} instead`)
  }
  return ready
}

export async function getWhatsAppProvider(audience: SenderAudience = 'customer'): Promise<WhatsAppProvider> {
  const own = await ownSender('whatsapp', audience)
  if (own === 'broken') return unavailable('twilio', 'WhatsApp sender credentials unavailable')
  if (own === 'none') return unavailable('twilio', 'This store has no WhatsApp number yet')
  if (own !== 'platform') return own.provider === 'meta' ? metaWhatsAppProviderFor(own) : own.provider === 'aws' ? awsWhatsAppProviderFor(own) : twilioWhatsAppProviderFor(own)
  return platformWhatsApp()
}

async function platformWhatsApp(): Promise<WhatsAppProvider> {
  try {
    const policy = (await getProviderPolicy()).whatsappProvider
    const chosen: ProviderName = policy === 'meta' || policy === 'aws' ? policy : 'twilio'
    return await registryPick('whatsapp', chosen, { twilio: twilioWhatsAppProvider, aws: awsWhatsAppProvider, meta: metaWhatsAppProvider })
  } catch {
    return twilioWhatsAppProvider
  }
}

/** Whether each platform provider can actually send (AWS stays unavailable until onboarding completes). */
/** What the flagship sends from when it has no number saved for an audience: the platform's providers (the env). */
export async function platformDefaultSenders(): Promise<Record<MessagingChannel, { provider: ProviderName; from: string } | null>> {
  const [sms, wa] = await Promise.all([platformSms(), platformWhatsApp()])
  const of = (p: SmsProvider | WhatsAppProvider) => (p.configured && p.from ? { provider: p.name, from: p.from.replace(/^whatsapp:/i, '') } : null)
  return { sms: of(sms), whatsapp: of(wa) }
}

export function messagingProviderReadiness(): { sms: Record<'twilio' | 'aws', boolean>; whatsapp: Record<'twilio' | 'aws' | 'meta', boolean> } {
  return {
    sms: { twilio: twilioSmsProvider.configured, aws: awsSmsProvider.configured },
    whatsapp: { twilio: twilioWhatsAppProvider.configured, aws: awsWhatsAppProvider.configured, meta: metaWhatsAppProvider.configured },
  }
}

type Chan = 'sms' | 'whatsapp'
type Named = 'twilio' | 'aws' | 'meta'
export type EffectiveProvider = { chosen: Named; effective: Named | null; fellBack: boolean; needs: string | null; requires: Record<'twilio' | 'aws', string> & { meta?: string } }
const NEEDS: Record<Chan, Record<'twilio' | 'aws', string> & { meta?: string }> = {
  sms: { twilio: 'TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN', aws: 'AWS_SMS_ORIGINATION (a registered sender ID)' },
  whatsapp: { twilio: 'TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN', aws: 'AWS_WHATSAPP_PHONE_NUMBER_ID (a WhatsApp number linked to AWS)', meta: 'META_WHATSAPP_PHONE_NUMBER_ID and META_WHATSAPP_TOKEN (a number on the Meta Cloud API)' },
}

/** Which platform provider actually sends per channel, given the chosen ones (default Twilio): the chosen one when ready, else the other when ready, else none. `needs` names what the chosen one lacks. */
export function messagingEffective(chosen?: Partial<Record<Chan, string | null | undefined>>): Record<Chan, EffectiveProvider> {
  const r = messagingProviderReadiness()
  const ready: Record<Chan, Partial<Record<Named, boolean>>> = r
  const one = (ch: Chan): EffectiveProvider => {
    const c: Named = chosen?.[ch] === 'aws' ? 'aws' : chosen?.[ch] === 'meta' && ch === 'whatsapp' ? 'meta' : 'twilio'
    const o: Named = c === 'twilio' ? 'aws' : 'twilio'
    if (ready[ch][c]) return { chosen: c, effective: c, fellBack: false, needs: null, requires: NEEDS[ch] }
    return { chosen: c, effective: ready[ch][o] ? o : null, fellBack: !!ready[ch][o], needs: NEEDS[ch][c] ?? null, requires: NEEDS[ch] }
  }
  return { sms: one('sms'), whatsapp: one('whatsapp') }
}

export type { SmsProvider, WhatsAppProvider, ProviderName } from './types'
