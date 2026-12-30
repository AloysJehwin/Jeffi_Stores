import { logMessage } from '@/lib/shared/message-log'
import { VIA_MESSAGING_SERVICE } from '@/lib/shared/log-columns'
import { messagingInline, remoteSend } from '@/lib/shared/messaging/remote'
import { storeBaseUrlAsync, storeSignature } from '@/lib/catalog/brand'
import { orderUrlByNumber } from '@/lib/shared/customer-links'
import { getFeatureFlags } from '@/lib/catalog/site-controls'
import { getSmsProvider } from '@/lib/shared/messaging'
import { messagingGateAllows } from '@/lib/shared/messaging/billing'
import { sendByTemplate } from '@/lib/shared/send-by-template'
import { smsShortUrl } from '@/lib/messaging/short-links'
import type { SenderAudience } from '@/lib/messaging/audiences'
import type { LibraryTemplate } from '@/lib/messaging/library'
import { smsMessageType } from '@/lib/shared/messaging/aws-provider'
import { toE164 } from '@/lib/shared/phone'
import { INDIA_REGION } from '@/lib/region/store-region'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { reachesAbroad } from '@/lib/messaging/abroad'
import { currencyDigits } from '@jeffi/i18n'

// SMS send path. The provider (Twilio today, AWS later) is chosen per-tenant by the Site Controls
// selector in src/lib/shared/messaging; this file owns the shared concerns: phone normalization,
// the channel-enabled gate, and audit logging.
//
// SMS can be turned off two ways: the Site Controls "SMS" toggle (per-tenant, feature_sms_enabled)
// or the env SMS_DISABLED kill-switch. The env value is the DEFAULT the Site Controls flag falls
// back to, so checking the flag honors both.

// Is SMS enabled for the current tenant? Honors the Site Controls toggle (feature_sms_enabled),
// which itself defaults to `SMS_DISABLED !== 'true'`. getFeatureFlags never throws, but the catch
// keeps this self-contained so a resolver hiccup can't harden into a silent outage.
async function smsChannelEnabled(): Promise<boolean> {
  try {
    return (await getFeatureFlags()).smsEnabled
  } catch {
    return process.env.SMS_DISABLED !== 'true'
  }
}

// E.164 for sending (lib/shared/phone). A bare number reads as Indian unless the caller names its country; a store
// outside India saves E.164, which passes through.
function normalizePhone(phone: string | null | undefined, country: string = INDIA_REGION.country): string | null {
  return toE164(phone, country)
}

// `kind` labels the message for the audit log. 'otp' is never persisted.
async function sendSMS(to: string | null | undefined, body: string, kind: string): Promise<boolean> {
  const normalized = normalizePhone(to)
  if (!normalized) return false
  if (!(await smsChannelEnabled())) return false
  if (!(await messagingGateAllows('sms', false))) return false
  if (!messagingInline()) {
    const r = await remoteSend({ channel: 'sms', to: normalized, body, metadata: { kind } })
    logMessage({ channel: 'sms', to: normalized, from: 'messaging-service', body, kind, status: r.ok ? 'sent' : 'failed', providerSid: r.providerRef, provider: VIA_MESSAGING_SERVICE, error: r.error, deliveryStatus: r.ok ? 'estimated' : undefined })
    return r.ok
  }
  const provider = await getSmsProvider()
  if (!provider.configured) return false
  try {
    const sid = await provider.sendText(normalized, body)
    const { debitMessageEstimate } = await import('@/lib/shared/messaging/billing')
    const { estimateFor } = await import('@/lib/shared/messaging/pricing')
    await debitMessageEstimate({ channel: 'sms', providerSid: sid, provider: provider.name })
    logMessage({
      channel: 'sms',
      to: normalized,
      from: provider.from,
      body,
      kind,
      status: 'sent',
      providerSid: sid,
      provider: provider.name,
      price: estimateFor('sms', provider.name),
      deliveryStatus: 'estimated',
    })
    return true
  } catch (err: any) {
    logMessage({
      channel: 'sms',
      to: normalized,
      from: provider.from,
      body,
      kind,
      status: 'failed',
      error: err?.message,
      provider: provider.name,
    })
    return false
  }
}

// Marketing/campaign SMS — paired with the WhatsApp send so a campaign targeting a mobile reaches
// the customer on BOTH channels. Tagged with the campaign entity so the campaign detail page can
// show a per-campaign SMS log. Best-effort; shares the campaign's dedup with the WhatsApp send.
export async function sendCampaignSMS(params: {
  phone?: string | null
  body: string
  kind: string
  userId?: string | null
  /** The language `body` is written in. */
  locale?: string | null
  /** The library template `body` was rendered from; its India DLT ids go with the send. */
  template?: Pick<LibraryTemplate, 'slug' | 'category' | 'dlt_template_id' | 'dlt_header' | 'dlt_route'> | null
}): Promise<boolean> {
  const normalized = normalizePhone(params.phone)
  const skip = (why: string) => (console.warn(`[campaign-sms] ${params.kind} skipped: ${why}`), false)
  if (!normalized) return skip('invalid phone')
  if (!(await smsChannelEnabled())) return skip('SMS turned off')
  if (!(await messagingGateAllows('sms', true))) return skip('messaging wallet balance too low')
  const provider = await getSmsProvider()
  if (!provider.configured) return skip(`provider ${provider.name} not configured`)
  const t = params.template
  const messageType = smsMessageType(t?.dlt_route, t?.category ?? 'marketing')
  // India on the AWS DLT route: carriers reject text that isn't a registered template, and offers need a promotional header.
  if (provider.name === 'aws' && normalized.startsWith('+91')) {
    if (!t?.dlt_template_id) return skip('no DLT template for this text')
    if (messageType === 'PROMOTIONAL' && !t.dlt_header) return skip('no promotional DLT header')
  }
  try {
    const sid = await provider.sendText(normalized, params.body, { dltTemplateId: t?.dlt_template_id, dltHeader: t?.dlt_header, messageType, templateSlug: t?.slug })
    const { debitMessageEstimate } = await import('@/lib/shared/messaging/billing')
    const { estimateFor } = await import('@/lib/shared/messaging/pricing')
    await debitMessageEstimate({ channel: 'sms', providerSid: sid, provider: provider.name })
    logMessage({
      channel: 'sms',
      to: normalized,
      from: provider.from,
      body: params.body,
      kind: params.kind,
      status: 'sent',
      providerSid: sid,
      userId: params.userId ?? null,
      entityType: 'campaign',
      entityId: params.kind,
      provider: provider.name,
      price: estimateFor('sms', provider.name),
      deliveryStatus: 'estimated',
      locale: params.locale,
    })
    return true
  } catch (err: any) {
    logMessage({
      channel: 'sms',
      to: normalized,
      from: provider.from,
      body: params.body,
      kind: params.kind,
      status: 'failed',
      error: err?.message,
      userId: params.userId ?? null,
      entityType: 'campaign',
      entityId: params.kind,
      provider: provider.name,
      locale: params.locale,
    })
    return false
  }
}

// ── Notification templates ────────────────────────────────────────────────────

// Links go out as https://img.<root>/JEFFIS/<code>, the DLT-registered CTA prefix.
async function orderLink(orderNumber: string): Promise<string> {
  return smsShortUrl((await orderUrlByNumber(orderNumber)) ?? `${await storeBaseUrlAsync()}/account/orders`)
}

// Each wrapper normalizes the phone, honors the kill switch, resolves store_name + any derived vars,
// then dispatches via sendByTemplate. Message body lives in the templates library (seed slug shown).
// A link is a thunk, so no short link is made for a message that the gates above drop.
type SmsVar = string | number | (() => Promise<string>)

async function sendBySlug(
  phone: string | null | undefined,
  slug: string,
  variables: Record<string, SmsVar>,
  reference?: string,
  audience?: SenderAudience
): Promise<boolean> {
  const normalized = normalizePhone(phone)
  if (!normalized) return false
  if (!(await smsChannelEnabled()) && !(await reachesAbroad('sms', normalized))) return false
  const { name: store_name } = await storeSignature()
  const vars = Object.fromEntries(await Promise.all(Object.entries(variables).map(async ([k, v]) => [k, typeof v === 'function' ? await v() : v] as const)))
  const res = await sendByTemplate({
    channel: 'sms',
    slug,
    to: normalized,
    variables: { store_name, ...vars },
    reference,
    ...(audience ? { audience } : {}),
  })
  return res.status !== 'failed' && res.status !== 'skipped'
}

export async function sendOrderConfirmedSMS(params: {
  phone?: string | null
  orderNumber: string
  total: number
}): Promise<boolean> {
  // The template says "Rs.", or the store's sign abroad; a currency-formatted total would double the symbol.
  const region = await getStoreRegion()
  const digits = currencyDigits(region.currency)
  const total = region.isIndia
    ? new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(params.total)
    : new Intl.NumberFormat('en', { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(params.total)
  return sendBySlug(params.phone, 'order/confirmed', {
    order_number: params.orderNumber,
    total,
    short_url: () => orderLink(params.orderNumber),
  })
}

export async function sendOrderShippedSMS(params: {
  phone?: string | null
  orderNumber: string
  trackingId?: string | null
  courier?: string | null
}): Promise<boolean> {
  return sendBySlug(params.phone, 'order/shipped', {
    order_number: params.orderNumber,
    courier: params.courier ?? '',
    awb: params.trackingId ?? '',
    short_url: () => orderLink(params.orderNumber),
  })
}

export async function sendOrderDeliveredSMS(params: { phone?: string | null; orderNumber: string }): Promise<boolean> {
  return sendBySlug(params.phone, 'order/delivered', {
    order_number: params.orderNumber,
    short_url: () => orderLink(params.orderNumber),
  })
}

export async function sendAccessGrantedSMS(params: {
  phone?: string | null
  orderNumber: string
  vaultUrl: string
}): Promise<boolean> {
  return sendBySlug(params.phone, 'order/access-granted', {
    order_number: params.orderNumber,
    vault_url: () => smsShortUrl(params.vaultUrl),
  })
}

export async function sendOrderCancelledSMS(params: {
  phone?: string | null
  orderNumber: string
  reason?: string | null
}): Promise<boolean> {
  return sendBySlug(params.phone, 'order/cancelled', {
    order_number: params.orderNumber,
    reason: params.reason ?? '',
  })
}

export async function sendOTPSMS(params: { phone?: string | null; otp: string; audience?: SenderAudience }): Promise<boolean> {
  return sendBySlug(params.phone, 'otp/verify', {
    code: params.otp,
    ttl_minutes: 10,
  }, undefined, params.audience)
}

export async function sendVariantChangeRequestedSMS(params: {
  phone?: string | null
  orderNumber: string
  orderUrl: string
}): Promise<boolean> {
  return sendBySlug(params.phone, 'order/variant-change-requested', {
    order_number: params.orderNumber,
    order_url: () => smsShortUrl(params.orderUrl),
  })
}

export async function sendPaymentFailedSMS(params: { phone?: string | null; orderNumber: string }): Promise<boolean> {
  return sendBySlug(params.phone, 'order/payment-failed', {
    order_number: params.orderNumber,
    short_url: () => orderLink(params.orderNumber),
  })
}

export async function sendOutForDeliverySMS(params: { phone?: string | null; orderNumber: string }): Promise<boolean> {
  return sendBySlug(params.phone, 'order/out-for-delivery', {
    order_number: params.orderNumber,
  })
}
