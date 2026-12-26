import { queryOne } from '@/lib/shared/db'
import { moneyText } from '@/lib/orders/store-money'
import { getStoreRegion } from '@/lib/region/store-region-server'
import {
  sendOrderConfirmedSMS,
  sendOrderShippedSMS,
  sendOrderDeliveredSMS,
  sendAccessGrantedSMS,
  sendOrderCancelledSMS,
  sendPaymentFailedSMS,
  sendOutForDeliverySMS,
  sendVariantChangeRequestedSMS,
} from '@/lib/shared/sms'
import {
  sendOrderConfirmedWhatsApp,
  sendOrderShippedWhatsApp,
  sendOrderDeliveredWhatsApp,
  sendAccessGrantedWhatsApp,
  sendOrderCancelledWhatsApp,
  sendPaymentFailedWhatsApp,
  sendOutForDeliveryWhatsApp,
  sendVariantChangeRequestedWhatsApp,
} from '@/lib/shared/whatsapp'
import { notifyPush } from '@/lib/push/notify'
import { recipientLocale } from '@/lib/messaging/recipient-locale'
import { getTranslator } from '@jeffi/i18n/load'
import { formatDate, type MessageValues } from '@jeffi/i18n'
import { mayContactBuyer } from '@/lib/marketplace/buyer-contact'

// Unified order-notification dispatcher.
// Always fire-and-forget. Routes each order event to the customer's chosen
// channel (sms | whatsapp). Email is sent separately by the caller.
// notification_channel = 'email' (default) → no SMS/WhatsApp here.
// Every event also lands in the app inbox and goes out as an app push (pushOrder), whatever the channel.

type Channel = 'email' | 'sms' | 'whatsapp' | null | undefined

interface Recipient {
  phone: string | null
  notification_channel: Channel
}

async function getRecipient(userId: string | null): Promise<Recipient | null> {
  if (!userId) return null
  return queryOne<Recipient>('SELECT phone, notification_channel FROM users WHERE id = $1', [userId])
}

// Inbox row + app push for an order event, in the buyer's language. Detached so it never delays or fails
// the SMS/WhatsApp path. `amount` reads in the order's own currency. i18n-keys: messaging.push.order.*
function pushOrder(userId: string | null, orderNumber: string, type: string, event: string, values: MessageValues = {}, amount?: number): void {
  if (!userId) return
  ;(async () => {
    const order = await queryOne<{ id: string; source: string | null; delivery_speed: string | null; delivery_promise_at: Date | string | null; currency: string | null }>(
      'SELECT id, source, delivery_speed, delivery_promise_at, currency FROM orders WHERE order_number = $1',
      [orderNumber]
    ).catch(() => null)
    if (!mayContactBuyer(order?.source)) return
    const id = typeof order?.id === 'string' ? order.id : null
    const locale = await recipientLocale({ userId })
    const t = await getTranslator(locale, 'messaging')
    const region = await getStoreRegion()
    const total = amount === undefined ? {} : { total: moneyText(amount, order?.currency || region.currency, { maximumFractionDigits: 2 }) }
    let body = t(`push.order.${event}.body`, { orderNumber, ...values, ...total })
    // Same-day / next-day orders repeat their promise while it is still ahead.
    const speed = order?.delivery_speed
    if ((event === 'confirmed' || event === 'shipped') && order?.delivery_promise_at && (speed === 'same_day' || speed === 'next_day')) {
      const when = formatDate(order.delivery_promise_at, locale, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }, region.timeZone, region.country)
      body = `${body} ${t('push.order.promise', { speed: speed === 'same_day' ? t('push.order.speedSameDay') : t('push.order.speedNextDay'), when })}`
    }
    await notifyPush(userId, {
      category: 'orders',
      type,
      title: t(`push.order.${event}.title`),
      body,
      locale,
      link: id ? `/account/orders/${id}` : '/account/orders',
      source: 'transactional',
      sourceRef: id ?? orderNumber,
      collapseKey: `order-${orderNumber}`.slice(0, 64),
    })
  })().catch(() => {})
}

function dispatch(
  channel: Channel,
  phone: string | null,
  sms: () => Promise<boolean>,
  whatsapp: () => Promise<boolean>
): void {
  if (!phone) return
  if (channel === 'sms') {
    sms().catch(() => {})
  } else if (channel === 'whatsapp') {
    // WhatsApp first; if it fails (e.g. template not yet approved), fall back to SMS.
    whatsapp()
      .then(ok => {
        if (!ok) sms().catch(() => {})
      })
      .catch(() => {
        sms().catch(() => {})
      })
  }
}

export async function notifyOrderConfirmed(userId: string | null, orderNumber: string, total: number): Promise<void> {
  pushOrder(userId, orderNumber, 'order_confirmed', 'confirmed', {}, Number(total || 0))
  const r = await getRecipient(userId)
  if (!r) return
  dispatch(
    r.notification_channel,
    r.phone,
    () => sendOrderConfirmedSMS({ phone: r.phone, orderNumber, total }),
    () => sendOrderConfirmedWhatsApp({ phone: r.phone, orderNumber, total })
  )
}

export async function notifyOrderShipped(
  userId: string | null,
  orderNumber: string,
  courier?: string | null,
  trackingId?: string | null
): Promise<void> {
  pushOrder(userId, orderNumber, 'order_shipped', 'shipped', {
    known: courier && trackingId ? 'both' : courier ? 'courier' : trackingId ? 'tracking' : 'none',
    courier: courier ?? '',
    trackingId: trackingId ?? '',
  })
  const r = await getRecipient(userId)
  if (!r) return
  dispatch(
    r.notification_channel,
    r.phone,
    () => sendOrderShippedSMS({ phone: r.phone, orderNumber, courier, trackingId }),
    () => sendOrderShippedWhatsApp({ phone: r.phone, orderNumber, courier, trackingId })
  )
}

export async function notifyOrderDelivered(userId: string | null, orderNumber: string): Promise<void> {
  pushOrder(userId, orderNumber, 'order_delivered', 'delivered')
  const r = await getRecipient(userId)
  if (!r) return
  dispatch(
    r.notification_channel,
    r.phone,
    () => sendOrderDeliveredSMS({ phone: r.phone, orderNumber }),
    () => sendOrderDeliveredWhatsApp({ phone: r.phone, orderNumber })
  )
}

export async function notifyAccessGranted(userId: string | null, orderNumber: string): Promise<void> {
  pushOrder(userId, orderNumber, 'access_granted', 'accessGranted')
  const r = await getRecipient(userId)
  if (!r) return
  const { vaultLibraryUrl } = await import('@/lib/vault/links')
  const vaultUrl = await vaultLibraryUrl()
  dispatch(
    r.notification_channel,
    r.phone,
    () => sendAccessGrantedSMS({ phone: r.phone, orderNumber, vaultUrl }),
    () => sendAccessGrantedWhatsApp({ phone: r.phone, orderNumber, vaultUrl })
  )
}

export async function notifyOrderCancelled(userId: string | null, orderNumber: string): Promise<void> {
  pushOrder(userId, orderNumber, 'order_cancelled', 'cancelled')
  const r = await getRecipient(userId)
  if (!r) return
  dispatch(
    r.notification_channel,
    r.phone,
    () => sendOrderCancelledSMS({ phone: r.phone, orderNumber }),
    () => sendOrderCancelledWhatsApp({ phone: r.phone, orderNumber })
  )
}

export async function notifyOutForDelivery(userId: string | null, orderNumber: string): Promise<void> {
  pushOrder(userId, orderNumber, 'out_for_delivery', 'outForDelivery')
  const r = await getRecipient(userId)
  if (!r) return
  dispatch(
    r.notification_channel,
    r.phone,
    () => sendOutForDeliverySMS({ phone: r.phone, orderNumber }),
    () => sendOutForDeliveryWhatsApp({ phone: r.phone, orderNumber })
  )
}

export async function notifyPaymentFailed(userId: string | null, orderNumber: string): Promise<void> {
  pushOrder(userId, orderNumber, 'payment_failed', 'paymentFailed')
  const r = await getRecipient(userId)
  if (!r) return
  dispatch(
    r.notification_channel,
    r.phone,
    () => sendPaymentFailedSMS({ phone: r.phone, orderNumber }),
    () => sendPaymentFailedWhatsApp({ phone: r.phone, orderNumber })
  )
}

// Admin-initiated variant change awaiting the customer's approval. Needs the
// order deep-link, so the caller passes a prebuilt URL. WhatsApp uses the
// variant-change template (falls back to SMS if not yet configured).
export async function notifyVariantChangeRequested(
  userId: string | null,
  orderNumber: string,
  orderUrl: string
): Promise<void> {
  pushOrder(userId, orderNumber, 'variant_change_requested', 'changeRequested')
  const r = await getRecipient(userId)
  if (!r) return
  dispatch(
    r.notification_channel,
    r.phone,
    () => sendVariantChangeRequestedSMS({ phone: r.phone, orderNumber, orderUrl }),
    () =>
      sendVariantChangeRequestedWhatsApp({
        phone: r.phone,
        orderNumber,
        url: orderUrl,
        entity: { entityType: 'orders' },
      })
  )
}
