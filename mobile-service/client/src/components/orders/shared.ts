import type { OrderDetails, ReturnInfo } from '../../api/account'
import { getTranslations } from '../../i18n'
import { fmtDate } from '../../lib/format'
import { absUrl } from '../../lib/links'
import { currentRegion } from '../../stores/regionStore'
import { unitSymbol } from '../../../../../infra/shared/api-contracts/src/unit-symbol'

// Constants and formatters the order detail sections share.

const ROOT_DOMAIN = (process.env.EXPO_PUBLIC_ROOT_DOMAIN || 'jeffistores.in').replace(/^\.+|\/+$/g, '')

export const CANCELLABLE_STATUSES = ['pending', 'confirmed', 'processing']
export const RETURN_STATUSES = ['return_requested', 'return_approved', 'return_received', 'return_rejected', 'returned']
export const DAY = 24 * 60 * 60 * 1000
/** Return reasons: the value goes to the API, the label is shown. */
export function returnReasons() {
  const tr = getTranslations('mobile.returns')
  return [
    { value: 'defective', label: tr('reasons.defective') },
    { value: 'wrong_item', label: tr('reasons.wrongItem') },
    { value: 'not_as_described', label: tr('reasons.notAsDescribed') },
    { value: 'damaged', label: tr('reasons.damaged') },
    { value: 'other', label: tr('reasons.other') },
  ]
}

export type Order = OrderDetails
export type OrderItem = OrderDetails['items'][number]
export type ReturnRequest = NonNullable<ReturnInfo['returnRequest']>
export type RefundBreakdown = ReturnInfo['refundBreakdown']

export const fmtQty = (q: number) => Number(Number(q).toFixed(3)).toString()
export const unitText = (label: string | null) => unitSymbol(label)
export const invoiceUrl = (slug: string | null, token: string) => `https://${slug ? `invoice-${slug}` : 'invoice'}.${ROOT_DOMAIN}/${token}`

export function thumbOf(item: OrderItem) {
  const img = item.products?.product_images?.find(i => i.is_primary) || item.products?.product_images?.[0]
  return img ? absUrl(img.thumbnail_url || img.image_url) : null
}

export function resolveOrderEdd(order: Order): string | null {
  if (!order.estimatedDeliveryDate) return null
  // A calendar day: its UTC midnight, read in UTC, is that day in every store.
  return fmtDate(order.estimatedDeliveryDate + 'T00:00:00Z', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' })
}

export function getEddDisplay(order: Order, edd: string): { label: string; sub: string; color: string } {
  const tr = getTranslations('mobile.orders')
  // A return is asked for a delivered order only: it stays delivered.
  if (order.status === 'delivered' || RETURN_STATUSES.includes(order.status))
    return {
      label: tr('eta.delivered'),
      sub: order.deliveredAt ? fmtDate(order.deliveredAt, { day: 'numeric', month: 'long', year: 'numeric' }) : edd,
      color: 'text-green-600 dark:text-green-400',
    }
  if (order.status === 'out_for_delivery') return { label: tr('eta.arrivingToday'), sub: tr('eta.outForDelivery'), color: 'text-accent-600 dark:text-accent-400' }
  const storeToday = new Date(new Date().toLocaleString('en-US', { timeZone: currentRegion().timeZone }))
  storeToday.setHours(0, 0, 0, 0)
  const eddDate = new Date(String(order.estimatedDeliveryDate).slice(0, 10) + 'T00:00:00Z')
  const diffDays = Math.round((eddDate.getTime() - storeToday.getTime()) / 86400000)
  if (diffDays === 0) return { label: tr('eta.arrivingToday'), sub: edd, color: 'text-accent-600 dark:text-accent-400' }
  if (diffDays === 1) return { label: tr('eta.arrivingTomorrow'), sub: edd, color: 'text-accent-600 dark:text-accent-400' }
  if (diffDays < 0) return { label: tr('eta.expectedBy', { date: edd }), sub: tr('eta.deliveryDelayed'), color: 'text-orange-600 dark:text-orange-400' }
  if (order.courierEdd && order.courierEdd === String(order.estimatedDeliveryDate).slice(0, 10)) return { label: tr('eta.expectedBy', { date: edd }), sub: tr('eta.courierEstimate'), color: 'text-foreground' }
  return { label: tr('eta.estimated'), sub: edd, color: 'text-foreground' }
}

/** The order's return / replacement eligibility, from its items' windows and the store's monthly limit. */
export function returnEligibility(order: Order, returnRequest: ReturnRequest | null, monthlyLimitReached: boolean) {
  const deliveryTs = (() => {
    const d = order.deliveredAt || order.updatedAt
    return d ? new Date(d).getTime() : 0
  })()
  const delivered = order.status === 'delivered' && !returnRequest && order.items.length > 0 && !!deliveryTs
  const canRefund = delivered && order.items.some(i => i.returnAllowed && Date.now() <= deliveryTs + i.returnWindowDays * DAY)
  const canReplace = delivered && order.items.some(i => i.replacementAllowed && Date.now() <= deliveryTs + i.replacementWindowDays * DAY)
  const canReturn = !monthlyLimitReached && (canRefund || canReplace)
  const returnWindowExpired =
    delivered &&
    !monthlyLimitReached &&
    !(canRefund || canReplace) &&
    (() => {
      const eligible = order.items.filter(i => i.returnAllowed || i.replacementAllowed)
      return eligible.length > 0 && eligible.every(i => Date.now() > deliveryTs + Math.max(i.returnWindowDays, i.replacementWindowDays) * DAY)
    })()
  return { deliveryTs, canRefund, canReplace, canReturn, returnWindowExpired }
}

export const returnTitle = (canRefund: boolean, canReplace: boolean) => {
  const tr = getTranslations('mobile.returns')
  return canRefund && canReplace ? tr('title.both') : canRefund ? tr('title.refund') : tr('title.replacement')
}
