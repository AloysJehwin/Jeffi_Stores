import { logMessage } from '@/lib/shared/message-log'
import { VIA_MESSAGING_SERVICE } from '@/lib/shared/log-columns'
import { storeBaseUrlAsync } from '@/lib/catalog/brand'
import { orderUrlByNumber } from '@/lib/shared/customer-links'
import { getFeatureFlags } from '@/lib/catalog/site-controls'
import { getWhatsAppProvider } from '@/lib/shared/messaging'
import { messagingGateAllows, debitMessageEstimate } from '@/lib/shared/messaging/billing'
import { estimateFor } from '@/lib/shared/messaging/pricing'
import { sendByTemplate } from '@/lib/shared/send-by-template'
import { headlineIn, isOwnHeadline } from '@/lib/campaigns/headlines'
import type { OutboundMedia } from '@/lib/shared/messaging/types'
import type { SenderAudience } from '@/lib/messaging/tenant-senders'
import { currentReplyScope } from '@/lib/replies/scope'
import { toE164 } from '@/lib/shared/phone'
import { INDIA_REGION } from '@/lib/region/store-region'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { chatPriceAbroad, reachesAbroad } from '@/lib/messaging/abroad'
import { formatMoney, type Translate } from '@jeffi/i18n'

// WhatsApp wrappers now dispatch via sendByTemplate (slug → messaging-service).
// Variable numbering must match the Meta-approved Twilio Content templates (see seed/catalog.ts).
// Infra kept here: channel gate, phone normalize, free-text (24h window), campaign-SID path, registry.

async function whatsappChannelEnabled(): Promise<boolean> {
  try { return (await getFeatureFlags()).whatsappEnabled }
  catch { return process.env.WHATSAPP_DISABLED !== 'true' }
}

// E.164 for sending (lib/shared/phone). A bare number reads as Indian unless the caller names its country; a store
// outside India saves E.164, which passes through, and so does a foreign number an Indian store replies to.
function normalizePhone(phone: string | null | undefined, country: string = INDIA_REGION.country): string | null {
  return toE164(phone, country)
}

// Outreach asks for utility templates only, and for messaging-service's refusal code back.
type UtilityOpts = { requireUtility?: boolean; onRefused?: (code: string) => void }

async function sendBySlug(
  phone: string | null | undefined,
  slug: string,
  variables: Record<string, string | number>,
  reference?: string,
  audience?: SenderAudience,
  // Values that are words of ours, not data: written again when a translated variant goes out.
  localize?: (t: Translate) => Record<string, string>,
  opts?: UtilityOpts
): Promise<boolean> {
  const normalized = normalizePhone(phone)
  if (!normalized) return false
  if (!(await whatsappChannelEnabled()) && !(await reachesAbroad('whatsapp', normalized))) return false
  const res = await sendByTemplate({ channel: 'whatsapp', slug, to: normalized, variables, reference, audience, localize, requireUtility: opts?.requireUtility })
  if (res.code) opts?.onRefused?.(res.code)
  const ok = res.status !== 'failed' && res.status !== 'skipped'
  if (res.status !== 'skipped') {
    const scope = currentReplyScope()
    logMessage({
      channel: 'whatsapp',
      to: normalized,
      from: 'messaging-service',
      body: res.body ?? `[${slug}]`,
      kind: slug.startsWith('otp/') ? 'otp' : slug,
      status: ok ? 'sent' : 'failed',
      error: res.error,
      providerSid: res.providerSid ?? null,
      provider: VIA_MESSAGING_SERVICE,
      locale: res.locale,
      entityType: scope?.entityType,
      entityId: scope?.entityId,
    })
  }
  return ok
}

export async function sendOTPWhatsApp(p: { phone?: string | null; otp: string; audience?: SenderAudience }): Promise<boolean> {
  return sendBySlug(p.phone, 'otp/verify', { '1': p.otp }, undefined, p.audience)
}

export async function sendOrderConfirmedWhatsApp(p: { phone?: string | null; orderNumber: string; total: number }): Promise<boolean> {
  const region = await getStoreRegion()
  const amount = region.isIndia
    ? new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(p.total)
    : formatMoney(p.total, { currency: region.currency })
  return sendBySlug(p.phone, 'order/confirmed', { '1': p.orderNumber, '2': amount })
}

export async function sendOrderShippedWhatsApp(p: { phone?: string | null; orderNumber: string; courier?: string | null; trackingId?: string | null }): Promise<boolean> {
  const courier = p.courier || 'courier'
  const tracking = p.trackingId || (await orderUrlByNumber(p.orderNumber)) || `${await storeBaseUrlAsync()}/account/orders`
  return sendBySlug(p.phone, 'order/shipped', { '1': p.orderNumber, '2': courier, '3': tracking }, undefined, undefined,
    p.courier ? undefined : t => ({ '2': t('fallback.courier') }))
}

export async function sendOrderDeliveredWhatsApp(p: { phone?: string | null; orderNumber: string }): Promise<boolean> {
  return sendBySlug(p.phone, 'order/delivered', { '1': p.orderNumber })
}

export async function sendAccessGrantedWhatsApp(p: { phone?: string | null; orderNumber: string; vaultUrl: string }): Promise<boolean> {
  return sendBySlug(p.phone, 'order/access-granted', { '1': p.orderNumber, '2': p.vaultUrl })
}

export async function sendOrderCancelledWhatsApp(p: { phone?: string | null; orderNumber: string }): Promise<boolean> {
  return sendBySlug(p.phone, 'order/cancelled', { '1': p.orderNumber })
}

export async function sendOutForDeliveryWhatsApp(p: { phone?: string | null; orderNumber: string }): Promise<boolean> {
  return sendBySlug(p.phone, 'order/out-for-delivery', { '1': p.orderNumber })
}

export async function sendPaymentFailedWhatsApp(p: { phone?: string | null; orderNumber: string }): Promise<boolean> {
  return sendBySlug(p.phone, 'order/payment-failed', { '1': p.orderNumber })
}

export async function sendPromoOfferWhatsApp(p: { phone?: string | null; headline: string; code: string; discount: string; localized?: { product?: string }; entity?: { entityType?: string; entityId?: string } }): Promise<boolean> {
  return sendBySlug(p.phone, 'promo/offer', { '1': p.headline, '2': p.code, '3': p.discount }, p.entity?.entityId, undefined,
    isOwnHeadline(p.headline) ? t => ({ '1': headlineIn(p.headline, t, { product: p.localized?.product }) ?? p.headline }) : undefined)
}
export async function sendNewArrivalsWhatsApp(p: { phone?: string | null; items: string }): Promise<boolean> {
  return sendBySlug(p.phone, 'promo/new-arrivals', { '1': p.items })
}
// `localized`: the product names in the customer's language (customerLines), for their translated template.
export async function sendAbandonedCartWhatsApp(p: { phone?: string | null; items: string; localized?: string; entity?: { entityType?: string; entityId?: string } }): Promise<boolean> {
  return sendBySlug(p.phone, 'cart/abandoned', { '1': p.items }, p.entity?.entityId, undefined, p.localized ? () => ({ '1': p.localized! }) : undefined)
}
export async function sendBackInStockWhatsApp(p: { phone?: string | null; product: string; localized?: string; entity?: { entityType?: string; entityId?: string } }): Promise<boolean> {
  return sendBySlug(p.phone, 'restock', { '1': p.product }, p.entity?.entityId, undefined, p.localized ? () => ({ '1': p.localized! }) : undefined)
}
export async function sendFestiveGreetingWhatsApp(p: { phone?: string | null; festival: string; discount: string }): Promise<boolean> {
  return sendBySlug(p.phone, 'promo/festive', { '1': p.festival, '2': p.discount })
}
export async function sendReorderReminderWhatsApp(p: { phone?: string | null; product: string }): Promise<boolean> {
  return sendBySlug(p.phone, 'promo/reorder', { '1': p.product })
}

export async function sendSupportAckWhatsApp(p: { phone?: string | null }): Promise<boolean> {
  return sendBySlug(p.phone, 'support/ack', {})
}
export async function sendSupportTicketCreatedWhatsApp(p: { phone?: string | null; ticket: string }): Promise<boolean> {
  return sendBySlug(p.phone, 'support/ticket-created', { '1': p.ticket })
}
/** `audience`: the number the customer wrote to, so the reply lands in the same chat. */
export async function sendSupportReplyWhatsApp(p: { phone?: string | null; message: string; audience?: SenderAudience } & UtilityOpts): Promise<boolean> {
  return sendBySlug(p.phone, 'support/reply', { '1': p.message }, undefined, p.audience, undefined, p)
}
export async function sendSupportResolvedWhatsApp(p: { phone?: string | null; ticket: string }): Promise<boolean> {
  return sendBySlug(p.phone, 'support/resolved', { '1': p.ticket })
}
export async function sendReturnInitiatedWhatsApp(p: { phone?: string | null; orderNumber: string }): Promise<boolean> {
  return sendBySlug(p.phone, 'return/initiated', { '1': p.orderNumber })
}
export async function sendRefundProcessedWhatsApp(p: { phone?: string | null; amount: string; orderNumber: string }): Promise<boolean> {
  return sendBySlug(p.phone, 'refund/processed', { '1': p.amount, '2': p.orderNumber })
}
export async function sendFeedbackRequestWhatsApp(p: { phone?: string | null; orderNumber: string; url: string; entity?: { entityType?: string; entityId?: string } }): Promise<boolean> {
  return sendBySlug(p.phone, 'feedback/request', { '1': p.orderNumber, '2': p.url }, p.entity?.entityId)
}
export async function sendVariantChangeRequestedWhatsApp(p: { phone?: string | null; orderNumber: string; url: string; entity?: { entityType?: string; entityId?: string } }): Promise<boolean> {
  return sendBySlug(p.phone, 'order/variant-change-requested', { '1': p.orderNumber, '2': p.url }, p.entity?.entityId)
}

export async function sendItemUnavailableWhatsApp(p: { phone?: string | null; orderNumber: string; item: string }): Promise<boolean> {
  // Meta rejects a parameter with newlines, tabs or more than 4 spaces in a row.
  const item = p.item.replace(/[\r\n\t]+/g, ' ').replace(/ {4,}/g, '   ').trim().slice(0, 80)
  return sendBySlug(p.phone, 'order/out-of-stock', { '1': p.orderNumber, '2': item })
}

// Free-text WA (24h customer-service window) — bypasses templates; used for support replies.
export async function sendFreeTextWhatsApp(params: {
  phone?: string | null
  body: string
  kind?: string
  audience?: SenderAudience
  /** The language of `body`, when code wrote it. */
  locale?: string
}): Promise<boolean> {
  return !!(await sendWhatsAppDirect({ phone: params.phone, text: params.body, kind: params.kind, audience: params.audience, locale: params.locale }))
}

/**
 * One free-form WhatsApp message (text, or media with an optional caption) inside the 24h window,
 * through the channel gate, wallet gate and audit log. Returns the provider message id, or null
 * when not sent.
 */
export async function sendWhatsAppDirect(params: {
  phone?: string | null
  text?: string
  media?: OutboundMedia
  kind?: string
  /** Which of the store's numbers sends it; staff conversations use 'admin'. */
  audience?: SenderAudience
  /** Provider id of the message to quote. */
  replyTo?: string | null
  /** A raw Cloud API message body without messaging_product/to (location, contacts); needs provider.sendRaw. */
  cloud?: Record<string, unknown>
  locale?: string
}): Promise<string | null> {
  const normalized = normalizePhone(params.phone)
  if (!normalized) return null
  if (!(await whatsappChannelEnabled()) && !(await reachesAbroad('whatsapp', normalized))) return null
  if (!(await messagingGateAllows('whatsapp', false))) return null
  const provider = await getWhatsAppProvider(params.audience ?? 'customer')
  if (!provider.configured) return null
  const kind = params.kind || 'support_reply'
  const body = params.cloud ? `[${String(params.cloud.type ?? 'message')}]` : params.media ? params.media.caption || `[${params.media.filename || params.media.kind}]` : params.text || ''
  if (params.cloud && !provider.sendRaw) {
    logMessage({ channel: 'whatsapp', to: normalized, from: provider.from, body, kind, status: 'failed', error: 'This WhatsApp provider cannot send this message type', provider: provider.name })
    return null
  }
  try {
    const rest = params.replyTo ? [{ replyTo: params.replyTo }] as const : []
    const sid = params.cloud ? await provider.sendRaw!(normalized, params.cloud, ...rest) : params.media ? await provider.sendMedia(normalized, params.media, ...rest) : await provider.sendText(normalized, params.text || '', ...rest)
    // Every provider is billed from the pricing sheet (Meta included, as messaging-service does); no status callback trues Meta up.
    const priceInr = await chatPriceAbroad(normalized, provider.name)
    await debitMessageEstimate({ channel: 'whatsapp', providerSid: sid, provider: provider.name, priceInr })
    logMessage({ channel: 'whatsapp', to: normalized, from: provider.from, body, kind, status: 'sent', providerSid: sid, provider: provider.name, price: priceInr ?? estimateFor('whatsapp', provider.name), deliveryStatus: 'estimated', locale: params.locale })
    return sid
  } catch (err: any) {
    logMessage({ channel: 'whatsapp', to: normalized, from: provider.from, body, kind, status: 'failed', error: err?.message, provider: provider.name, locale: params.locale })
    return null
  }
}

/** Blue ticks on an inbound WhatsApp message (no-op where the provider can't). */
export async function markWhatsAppRead(providerMessageId: string, audience: SenderAudience = 'customer'): Promise<void> {
  try {
    await (await getWhatsAppProvider(audience)).markRead(providerMessageId)
  } catch {
    /* best effort */
  }
}

/** "typing…" on the customer's phone against their newest message (Meta only); never throws, true when it went out. */
export async function sendWhatsAppTyping(providerMessageId: string, audience: SenderAudience = 'customer'): Promise<boolean> {
  try {
    if (!(await whatsappChannelEnabled())) return false
    const provider = await getWhatsAppProvider(audience)
    if (!provider.configured) return false
    await provider.markRead(providerMessageId, { typing: true })
    return true
  } catch {
    return false
  }
}

export { normalizePhone as normalizeWhatsAppPhone }

export const WA_TEMPLATE_REGISTRY: Record<
  string,
  { label: string; category: 'marketing' | 'support'; fields: string[] }
> = {
  promo_offer: { label: 'Promo Offer', category: 'marketing', fields: ['headline', 'code', 'discount'] },
  new_arrivals: { label: 'New Arrivals', category: 'marketing', fields: ['items'] },
  abandoned_cart: { label: 'Abandoned Cart', category: 'marketing', fields: ['items'] },
  back_in_stock: { label: 'Back in Stock', category: 'marketing', fields: ['product'] },
  festive_greeting: { label: 'Festive Greeting', category: 'marketing', fields: ['festival', 'discount'] },
  reorder_reminder: { label: 'Reorder Reminder', category: 'marketing', fields: ['product'] },
  support_ticket_created: { label: 'Ticket Created', category: 'support', fields: ['ticket'] },
  support_reply: { label: 'Support Reply', category: 'support', fields: ['message'] },
  support_resolved: { label: 'Ticket Resolved', category: 'support', fields: ['ticket'] },
  return_initiated: { label: 'Return Initiated', category: 'support', fields: ['orderNumber'] },
  refund_processed: { label: 'Refund Processed', category: 'support', fields: ['amount', 'orderNumber'] },
  feedback_request: { label: 'Feedback Request', category: 'support', fields: ['orderNumber', 'url'] },
}

export async function sendTemplateByKey(
  phone: string | null | undefined,
  key: string,
  vars: Record<string, string>
): Promise<boolean> {
  switch (key) {
    case 'promo_offer': return sendPromoOfferWhatsApp({ phone, headline: vars.headline, code: vars.code, discount: vars.discount })
    case 'new_arrivals': return sendNewArrivalsWhatsApp({ phone, items: vars.items })
    case 'abandoned_cart': return sendAbandonedCartWhatsApp({ phone, items: vars.items })
    case 'back_in_stock': return sendBackInStockWhatsApp({ phone, product: vars.product })
    case 'festive_greeting': return sendFestiveGreetingWhatsApp({ phone, festival: vars.festival, discount: vars.discount })
    case 'reorder_reminder': return sendReorderReminderWhatsApp({ phone, product: vars.product })
    case 'support_ticket_created': return sendSupportTicketCreatedWhatsApp({ phone, ticket: vars.ticket })
    case 'support_reply': return sendSupportReplyWhatsApp({ phone, message: vars.message })
    case 'support_resolved': return sendSupportResolvedWhatsApp({ phone, ticket: vars.ticket })
    case 'return_initiated': return sendReturnInitiatedWhatsApp({ phone, orderNumber: vars.orderNumber })
    case 'refund_processed': return sendRefundProcessedWhatsApp({ phone, amount: vars.amount, orderNumber: vars.orderNumber })
    case 'feedback_request': return sendFeedbackRequestWhatsApp({ phone, orderNumber: vars.orderNumber, url: vars.url })
    default: return false
  }
}
