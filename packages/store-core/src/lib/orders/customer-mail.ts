import { orderAddressSql } from '@jeffi/gst'
import { DEFAULT_LOCALE, createFormatters, currencyDigits } from '@jeffi/i18n'
import { queryMany, queryOne } from '@/lib/shared/db'
import { productLabel } from '@/lib/catalog/product-label'
import { ORDER_CHANGE, moneyBack } from '@/lib/finance/money-back'
import { orderUrl } from '@/lib/shared/customer-links'
import { getStoreLocales } from '@/lib/i18n/store-locales'
import { INDIA_REGION } from '@/lib/region/store-region'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { parcelCarrier, parcelNumber, trackingPage } from '@/lib/shipping/parcel'
import { countryLine, localityLine } from '@/lib/site/address-lines'
import { resolveTemplateVariables } from '@/lib/templates/variables'
import { findTokenKeys } from '@/lib/templates/variables-shared'
import { listPageTemplates } from '@/lib/messaging/library'
import { PAGES, scenarioFits, scenarioOf, type PlacementScenario } from '@/lib/messaging/placements'

// The order page's "Email the customer" panel: the templates offered for an order, the order details
// they fill in, and the tokens still unfilled before a send.

type OrderRow = {
  id: string
  order_number: string
  status: string
  payment_status: string | null
  user_id: string | null
  created_at: string
  total_amount: string
  customer_name: string | null
  customer_email: string | null
  u_email: string | null
  u_first: string | null
  u_last: string | null
  tracking_url: string | null
  awb_number: string | null
  tracking_number: string | null
  delhivery_shipment_id: string | null
  courier_name: string | null
  shipping_provider: string | null
  edd: string | null
  address: Record<string, string | null> | null
  payment_link_url: string | null
  payment_link_status: string | null
  /** The order's last refund request, rejected ones left out: its status and what its lines ask for. */
  return_status: string | null
  return_asked: string | null
  return_id: string | null
  return_at: string | null
  original_order_id: string | null
  currency: string | null
  /** What went back (order changes left out): since the last refund request, else since a replacement was made. */
  back: string | null
}

const loadOrder = (id: string) =>
  queryOne<OrderRow>(
    `SELECT o.id, o.order_number, o.status, o.payment_status, o.user_id::text, o.created_at, o.total_amount,
            o.customer_name, o.customer_email, u.email AS u_email, u.first_name AS u_first, u.last_name AS u_last,
            o.tracking_url, o.awb_number, o.tracking_number, o.delhivery_shipment_id::text, o.courier_name, o.shipping_provider,
            COALESCE(o.courier_edd, o.estimated_delivery_date)::text AS edd, ${orderAddressSql('o')} AS address,
            o.payment_link_url, o.payment_link_status, ret.status AS return_status, ret.asked::text AS return_asked,
            ret.id::text AS return_id, ret.created_at AS return_at, o.original_order_id::text, o.currency,
            -- A replacement's money sits on the order it replaced.
            (SELECT SUM(mb.amount) FROM (${moneyBack('COALESCE(o.original_order_id, o.id)')}) mb
              WHERE mb.purpose NOT IN ${ORDER_CHANGE}
                AND mb.at >= COALESCE(ret.created_at, CASE WHEN o.original_order_id IS NOT NULL THEN o.created_at END, '-infinity'))::text AS back
       FROM orders o LEFT JOIN users u ON u.id = o.user_id
       LEFT JOIN LATERAL (
         SELECT rr.id, rr.status, rr.created_at, (SELECT SUM(ri.refund_amount) FROM return_request_items ri WHERE ri.return_request_id = rr.id) AS asked
           FROM return_requests rr
          WHERE rr.order_id = o.id AND rr.type = 'refund' AND rr.status <> 'rejected'
          ORDER BY rr.created_at DESC LIMIT 1) ret ON true
      WHERE o.id = $1`,
    [id]
  )

const loadItems = (id: string) =>
  queryMany<{ id: string; product_name: string; variant_name: string | null; quantity: number }>(
    `SELECT id::text, product_name, variant_name, quantity FROM order_items WHERE order_id = $1 ORDER BY created_at, id`,
    [id]
  )

// Amounts are bare numbers at the currency's decimals: the template writes the sign before them in English style
// (messaging-service render.ts), so they take English digits too. Days are in the store's zone and language.
// An Indian store reads as before: English, Indian grouping, two decimals.
async function mailFormats() {
  const region = await getStoreRegion().catch(() => INDIA_REGION)
  const language = region.isIndia ? DEFAULT_LOCALE : ((await getStoreLocales().catch(() => null))?.defaultLocale ?? DEFAULT_LOCALE)
  const formats = { currency: region.currency, timeZone: region.timeZone, country: region.country }
  const money = createFormatters(DEFAULT_LOCALE, formats)
  const dates = createFormatters(language, formats)
  const digits = currencyDigits(region.currency)
  return {
    isIndia: region.isIndia,
    language,
    amount: (n: string | number | null) =>
      n == null || n === '' ? '' : money.number(Number(n), { minimumFractionDigits: digits, maximumFractionDigits: digits }),
    // A delivery date is a calendar day ('2026-05-10'), which formatDate reads the same in every zone.
    day: (d: string | null) => (d ? dates.date(d, { day: 'numeric', month: 'long', year: 'numeric' }) : ''),
  }
}
/**
 * The refund a mail names: an open return's, what it gives back after the return charge (after a withdrawal from the whole
 * order, everything paid less what went back before); a finished one's, what went back for it (nothing, when nothing
 * did); without a return, what went back on the order, else its total (a cancellation).
 */
async function refundNamed(o: OrderRow): Promise<number | string> {
  const total = Number(o.total_amount)
  if (o.return_status && o.return_status !== 'completed') {
    const { wholeWithdrawal } = await import('@/lib/payments/refund')
    const whole = await wholeWithdrawal(o, { id: o.return_id, created_at: o.return_at }).catch(() => null)
    if (whole) return whole.amount
    const { returnChargeFor } = await import('@/lib/orders/return-charge')
    const charge = await returnChargeFor(o.id).catch(() => 0)
    const asked = Math.min(o.return_asked == null ? total : Number(o.return_asked), total)
    return Math.max(0, Math.round((asked - charge) * 100) / 100)
  }
  const back = Number(o.back) || 0
  return back > 0 || o.return_status ? back : o.total_amount
}
const itemName = (i: { product_name: string; variant_name: string | null }) => productLabel(i, ' - ')

function recipient(o: OrderRow) {
  const first = o.u_first || o.customer_name?.split(' ')[0] || ''
  const last = o.u_first ? o.u_last || '' : o.customer_name?.split(' ').slice(1).join(' ') || ''
  return { email: o.u_email || o.customer_email || '', first, last, name: [first, last].filter(Boolean).join(' ') || o.customer_name || '' }
}

export interface OrderMailTemplate {
  slug: string
  name: string
  subject: string
  preheader: string
  body: string
  layout: 'store' | 'none'
  scenario: Pick<PlacementScenario, 'id' | 'label' | 'reply' | 'pickItem'> | null
  /** The order is in a state the scenario suits (always true without a scenario). */
  fits: boolean
}

const rank = (s: PlacementScenario | null) => (s ? PAGES.order.scenarios.indexOf(s) : 99)

/** An order-page template as the panel shows it; with no order it suits any (a send to a list of orders). */
function toMailTemplate(t: Awaited<ReturnType<typeof listPageTemplates>>[number], o: OrderRow | null) {
  const s = scenarioOf('order', t.tags)
  return {
    slug: t.slug,
    name: t.name,
    subject: t.subject,
    preheader: t.preheader,
    body: t.body,
    layout: t.layout,
    scenario: s ? { id: s.id, label: s.label, reply: s.reply, pickItem: s.pickItem } : null,
    fits: o ? scenarioFits(s, o) : true,
    rank: rank(s),
  }
}
type Ranked = ReturnType<typeof toMailTemplate>
const byFitThenRank = (a: Ranked, b: Ranked) => Number(b.fits) - Number(a.fits) || a.rank - b.rank || a.name.localeCompare(b.name)

/** The order-page templates for this order, the ones that suit its state first. */
export async function orderMailTemplates(orderId: string) {
  const [o, items, list] = await Promise.all([loadOrder(orderId), loadItems(orderId), listPageTemplates('page:order')])
  if (!o) return null
  const templates: OrderMailTemplate[] = list
    .map(t => toMailTemplate(t, o))
    .sort(byFitThenRank)
    .map(({ rank: _rank, ...t }) => t)
  return {
    order: { status: o.status, paymentStatus: o.payment_status, email: recipient(o).email },
    items: items.map(i => ({ id: i.id, name: itemName(i), quantity: i.quantity })),
    templates,
  }
}

/**
 * The order-page templates for a send to a list of orders: every one that needs no item picked
 * (an item belongs to one order, so those stay on the order page).
 */
export async function orderListMailTemplates(): Promise<OrderMailTemplate[]> {
  const list = await listPageTemplates('page:order')
  return list
    .map(t => toMailTemplate(t, null))
    .filter(t => !t.scenario?.pickItem)
    .sort(byFitThenRank)
    .map(({ rank: _rank, ...t }) => t)
}

/**
 * The values an order-page email fills in: the store and customer ones plus the order's own. A token
 * whose value is empty here (no tracking yet, no item picked) is reported as unfilled. The payment link
 * is only created for a real send; a preview shows the current one or says it will be created.
 */
export async function orderMailVars(orderId: string, opts: { itemId?: string | null; createPaymentLink?: boolean; usesPaymentLink?: boolean } = {}) {
  const [o, items] = await Promise.all([loadOrder(orderId), loadItems(orderId)])
  if (!o) return null
  const { amount, day, isIndia, language } = await mailFormats()
  const r = recipient(o)
  const item = opts.itemId ? items.find(i => i.id === opts.itemId) : undefined
  const a = o.address ?? {}
  const orderPage = await orderUrl(o.id, o.user_id)
  let paymentUrl = o.payment_link_status === 'created' ? o.payment_link_url ?? '' : ''
  // Payment links collect rupees; abroad the order page shows how to pay.
  if (!isIndia) paymentUrl = o.payment_status === 'paid' ? '' : orderPage
  else if (opts.usesPaymentLink && opts.createPaymentLink) {
    const { createOrderPaymentLink } = await import('@/lib/payments/payment-link')
    paymentUrl = (await createOrderPaymentLink(orderId, 48, false)).paymentLinkUrl ?? ''
  } else if (opts.usesPaymentLink && !paymentUrl) paymentUrl = '(a payment link is created when you send)'
  const vars = await resolveTemplateVariables({
    recipient: { email: r.email, first_name: r.first, last_name: r.last },
    extra: {
      order_number: o.order_number ?? '',
      order_date: day(o.created_at),
      total: amount(o.total_amount),
      order_url: orderPage,
      tracking_url: trackingPage(o) ?? '',
      courier: parcelCarrier(o),
      awb: parcelNumber(o),
      expected_delivery: day(o.edd),
      refund_amount: amount(await refundNamed(o)),
      payment_url: paymentUrl,
      item_name: item ? itemName(item) : '',
      // Abroad the town line follows the address's country, which is named.
      delivery_address: [
        a.full_name, a.address_line1, a.address_line2, a.landmark,
        ...(isIndia || !o.address ? [[a.city, a.state].filter(Boolean).join(', '), a.postal_code] : [localityLine(a), countryLine(a, language)]),
      ]
        .filter(Boolean)
        .join(', '),
    },
  })
  return { vars, recipient: r, orderNumber: o.order_number }
}

/** Tokens in the texts that would be sent empty or as raw braces. */
export function unfilledTokens(texts: string[], vars: Record<string, string>): string[] {
  const has = new Map(Object.entries(vars).map(([k, v]) => [k.toLowerCase(), v]))
  return [...new Set(texts.flatMap(findTokenKeys))].filter(k => !has.get(k)?.trim())
}
