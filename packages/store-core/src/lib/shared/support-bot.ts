import type { Translate } from '@jeffi/i18n'
import { queryMany } from '@/lib/shared/db'

export interface SupportOrder {
  id: string
  order_number: string
  status: string
  payment_status: string
  total_amount: string
  tracking_number: string | null
  /** The carrier's tracking page saved on the order (own-carrier shipments, any country). */
  tracking_url?: string | null
  shipping_provider?: string | null
  created_at: string
}

export interface HistoryMessage {
  sender: string
  message: string
}

// Structured bot payload — rendered as interactive UI in SupportChat
export type BotPayload =
  | { type: 'text'; text: string }
  | { type: 'text_actions'; text: string; actions: BotAction[] }
  | {
      type: 'order_list'
      text: string
      orders: BotOrderCard[]
      context: 'view' | 'cancel' | 'return' | 'track' | 'payment'
    }
  | { type: 'order_detail'; order: BotOrderCard; actions: BotAction[] }
  | { type: 'nav'; text: string; links: BotNavLink[] }
  | { type: 'chips'; text: string; chips: BotChip[] }

export interface BotAction {
  label: string
  url?: string
  query?: string // sends as next user message
}

export interface BotNavLink {
  label: string
  url?: string
  query?: string
  icon?: 'orders' | 'account' | 'returns' | 'addresses' | 'invoices' | 'track'
}

export interface BotOrderCard {
  id: string
  order_number: string
  status: string
  payment_status: string
  total_amount: string
  tracking_number: string | null
  created_at: string
}

export interface BotChip {
  label: string
  query: string
}

export async function fetchUserOrders(userId: string): Promise<SupportOrder[]> {
  // A parcel's number is in awb_number; tracking_number is an old column nothing fills any more.
  return queryMany<SupportOrder>(
    `SELECT id::text, order_number, status, payment_status, total_amount::text,
            COALESCE(NULLIF(tracking_number, ''), awb_number) AS tracking_number, tracking_url, shipping_provider, created_at
       FROM orders WHERE user_id = $1 ORDER BY created_at DESC LIMIT 10`,
    [userId]
  )
}

function toCard(o: SupportOrder): BotOrderCard {
  return {
    id: o.id,
    order_number: o.order_number,
    status: o.status,
    payment_status: o.payment_status,
    total_amount: o.total_amount,
    tracking_number: o.tracking_number,
    created_at: o.created_at,
  }
}

// The order's own carrier link; a Delhivery parcel, which is saved without one, gets Delhivery's.
function trackUrl(o: SupportOrder): string | null {
  if (o.tracking_url) return o.tracking_url
  const delhivery = (o.shipping_provider ?? 'delhivery') === 'delhivery'
  return o.tracking_number && delhivery ? `https://www.delhivery.com/track/package/${encodeURIComponent(o.tracking_number)}` : null
}

function extractOrderFromHistory(history: HistoryMessage[], orders: SupportOrder[]): SupportOrder | null {
  const combined = history.map(h => h.message).join(' ')
  return longestMatch(combined, orders)
}

// Find an order number mentioned directly in a single message (e.g. the user just
// tapped an order card, which sends "track order #ORD-123"). Takes priority over
// the history scan so a freshly-selected order is honoured immediately.
function extractOrderFromText(text: string, orders: SupportOrder[]): SupportOrder | null {
  return longestMatch(text, orders)
}

// Returns the order whose number appears in `text`, preferring the LONGEST match.
// Order numbers can be substrings of one another (e.g. "ORD-123" is contained in
// "RPL-ORD-123"), so a plain first-match would pick the wrong order.
function longestMatch(text: string, orders: SupportOrder[]): SupportOrder | null {
  let best: SupportOrder | null = null
  for (const order of orders) {
    if (text.includes(order.order_number) && (!best || order.order_number.length > best.order_number.length)) {
      best = order
    }
  }
  return best
}

const CANCELLABLE = ['pending', 'confirmed', 'processing']
// 'granted' (digital, access granted) is deliberately absent: digital items are never returnable.
const RETURNABLE = ['delivered']

// `t` is the messaging catalog in the customer's language. Chip queries stay English: they come back as the
// customer's next message, which the keywords below read.
export function getBotPayload(
  msg: string,
  orders: SupportOrder[],
  history: HistoryMessage[],
  t: Translate,
  botName = t('support.bot.theAssistant'),
  india = true
): BotPayload {
  const m = msg.toLowerCase()
  const latest = orders[0]
  // Order the user just picked (named in this message) wins; else one referenced
  // earlier in the chat; else the most recent order.
  const selectedOrder = extractOrderFromText(msg, orders)
  const contextOrder = selectedOrder ?? extractOrderFromHistory(history, orders) ?? latest

  // ── All orders list ──────────────────────────────────────────────────────
  // Only when NO specific order was named — otherwise fall through to detail.
  if (
    !selectedOrder &&
    ((m.includes('all') && (m.includes('order') || m.includes('purchase'))) ||
      m.includes('my orders') ||
      (m.includes('list') && m.includes('order')) ||
      m.includes('order history') ||
      m.includes('purchase history'))
  ) {
    if (!orders.length) {
      return {
        type: 'text_actions',
        text: t('support.bot.noOrders'),
        actions: [{ label: t('support.bot.action.browseProducts'), url: '/products' }],
      }
    }
    return {
      type: 'order_list',
      text: t('support.bot.lastOrders', { count: orders.length }),
      orders: orders.map(toCard),
      context: 'view',
    }
  }

  // ── Tracking / shipping ──────────────────────────────────────────────────
  if (m.includes('track') || m.includes('shipping') || m.includes('shipped') || m.includes('dispatch')) {
    if (!contextOrder) {
      return {
        type: 'text_actions',
        text: t('support.bot.noOrders'),
        actions: [{ label: t('support.bot.action.browseProducts'), url: '/products' }],
      }
    }
    if (contextOrder.status === 'granted' && (selectedOrder || orders.length === 1)) {
      return {
        type: 'text_actions',
        text: t('support.bot.digitalOrder', { number: contextOrder.order_number }),
        actions: [{ label: t('support.bot.action.viewOrder'), url: `/account/orders/${contextOrder.id}` }],
      }
    }
    // If a specific order was picked, always show its detail (don't re-prompt).
    const track = trackUrl(contextOrder)
    if (!selectedOrder && !track && orders.length > 1) {
      return {
        type: 'order_list',
        text: t('support.bot.whichTrack'),
        orders: orders.map(toCard),
        context: 'track',
      }
    }
    return {
      type: 'order_detail',
      order: toCard(contextOrder),
      actions: [
        ...(track ? [{ label: t('support.bot.action.trackShipment'), url: track }] : []),
        { label: t('support.bot.action.viewOrder'), url: `/account/orders/${contextOrder.id}` },
      ],
    }
  }

  // ── Payment / invoice ────────────────────────────────────────────────────
  if (
    m.includes('payment') ||
    m.includes('paid') ||
    m.includes('invoice') ||
    m.includes('receipt') ||
    m.includes('bill')
  ) {
    if (!contextOrder) {
      return {
        type: 'text_actions',
        text: t('support.bot.noOrders'),
        actions: [{ label: t('support.bot.action.browseProducts'), url: '/products' }],
      }
    }
    if (!selectedOrder && orders.length > 1 && !extractOrderFromHistory(history, orders)) {
      return {
        type: 'order_list',
        text: t('support.bot.whichPayment'),
        orders: orders.map(toCard),
        context: 'payment',
      }
    }
    return {
      type: 'order_detail',
      order: toCard(contextOrder),
      actions: [
        { label: t('support.bot.action.viewInvoice'), url: `/account/orders/${contextOrder.id}` },
        { label: t('support.bot.action.allTransactions'), url: '/account/transactions' },
      ],
    }
  }

  // ── Cancel ───────────────────────────────────────────────────────────────
  if (m.includes('cancel')) {
    // Specific order picked → show its detail with a cancel action.
    if (selectedOrder) {
      const eligible = CANCELLABLE.includes(selectedOrder.status)
      return {
        type: 'order_detail',
        order: toCard(selectedOrder),
        actions: eligible
          ? [{ label: t('support.bot.action.requestCancellation'), url: `/account/orders/${selectedOrder.id}` }]
          : [
              { label: t('support.bot.action.viewOrder'), url: `/account/orders/${selectedOrder.id}` },
              { label: t('support.bot.action.contactAgent'), query: 'connect to agent' },
            ],
      }
    }
    const cancellable = orders.filter(o => CANCELLABLE.includes(o.status))
    if (!cancellable.length) {
      return {
        type: 'text_actions',
        text: t('support.bot.noneCancellable'),
        actions: [
          { label: t('support.bot.action.viewOrders'), url: '/account/orders' },
          { label: t('support.bot.action.contactAgent'), query: 'connect to agent' },
        ],
      }
    }
    return {
      type: 'order_list',
      text: t('support.bot.whichCancel'),
      orders: cancellable.map(toCard),
      context: 'cancel',
    }
  }

  // ── Return / refund / exchange ───────────────────────────────────────────
  if (m.includes('return') || m.includes('refund') || m.includes('exchange') || m.includes('replace')) {
    // Specific order picked → show its detail with a return action.
    if (selectedOrder) {
      const eligible = RETURNABLE.includes(selectedOrder.status)
      return {
        type: 'order_detail',
        order: toCard(selectedOrder),
        actions: eligible
          ? [{ label: t('support.bot.action.requestReturn'), url: `/account/orders/${selectedOrder.id}` }]
          : [
              { label: t('support.bot.action.viewOrder'), url: `/account/orders/${selectedOrder.id}` },
              { label: t('support.bot.action.contactAgent'), query: 'connect to agent' },
            ],
      }
    }
    const returnable = orders.filter(o => RETURNABLE.includes(o.status))
    if (!returnable.length) {
      return {
        type: 'text_actions',
        text: t('support.bot.noneReturnable'),
        actions: [
          { label: t('support.bot.action.viewOrders'), url: '/account/orders' },
          { label: t('support.bot.action.contactAgent'), query: 'connect to agent' },
        ],
      }
    }
    return {
      type: 'order_list',
      text: t('support.bot.whichReturn'),
      orders: returnable.map(toCard),
      context: 'return',
    }
  }

  // ── A specific order was named but no cancel/return/track/payment intent ──
  // (e.g. "details for order #ORD-123" from tapping a card in the all-orders list)
  if (selectedOrder) {
    const track = trackUrl(selectedOrder)
    return {
      type: 'order_detail',
      order: toCard(selectedOrder),
      actions: [
        { label: t('support.bot.action.viewOrder'), url: `/account/orders/${selectedOrder.id}` },
        ...(track ? [{ label: t('support.bot.action.trackShipment'), url: track }] : []),
        ...(CANCELLABLE.includes(selectedOrder.status)
          ? [{ label: t('support.bot.action.cancelOrder'), query: `i want to cancel order #${selectedOrder.order_number}` }]
          : []),
        ...(RETURNABLE.includes(selectedOrder.status)
          ? [{ label: t('support.bot.action.returnOrder'), query: `i want to return order #${selectedOrder.order_number}` }]
          : []),
      ],
    }
  }

  // ── Latest / recent order ─────────────────────────────────────────────────
  if (
    m.includes('latest order') ||
    m.includes('recent order') ||
    m.includes('last order') ||
    (m.includes('order') && (m.includes('status') || m.includes('update') || m.includes('where'))) ||
    (m.includes('status') && !m.includes('payment'))
  ) {
    if (!latest) {
      return {
        type: 'text_actions',
        text: t('support.bot.noOrders'),
        actions: [{ label: t('support.bot.action.browseProducts'), url: '/products' }],
      }
    }
    return {
      type: 'order_detail',
      order: toCard(latest),
      actions: [
        { label: t('support.bot.action.viewOrder'), url: `/account/orders/${latest.id}` },
        ...(trackUrl(latest) ? [{ label: t('support.bot.action.trackShipment'), url: trackUrl(latest)! }] : []),
        ...(CANCELLABLE.includes(latest.status)
          ? [{ label: t('support.bot.action.cancelOrder'), url: `/account/orders/${latest.id}` }]
          : []),
      ],
    }
  }

  // ── Delivery / ETA ────────────────────────────────────────────────────────
  if (
    m.includes('delivery') ||
    m.includes('deliver') ||
    m.includes('arrive') ||
    m.includes('eta') ||
    m.includes('when will')
  ) {
    return {
      type: 'text_actions',
      text: t('support.bot.deliveryTime'),
      actions: [
        { label: t('support.bot.action.myOrders'), url: '/account/orders' },
        { label: t('support.bot.action.checkPincode'), query: india ? 'check delivery pincode' : 'check delivery postcode' },
      ],
    }
  }

  // ── Account / profile ─────────────────────────────────────────────────────
  if (m.includes('account') || m.includes('profile') || m.includes('setting')) {
    return {
      type: 'nav',
      text: t('support.bot.accountLinks'),
      links: [
        { label: t('support.bot.action.myOrders'), url: '/account/orders', icon: 'orders' },
        { label: t('support.bot.action.addresses'), url: '/account/addresses', icon: 'addresses' },
        { label: t('support.bot.action.transactions'), url: '/account/transactions', icon: 'invoices' },
        { label: t('support.bot.action.accountSettings'), url: '/account', icon: 'account' },
      ],
    }
  }

  // ── Address ───────────────────────────────────────────────────────────────
  if (m.includes('address') || m.includes('pincode') || m.includes('location') || (!india && /post(al )?code|\bzip\b/.test(m))) {
    return {
      type: 'nav',
      text: t('support.bot.addressLinks'),
      links: [{ label: t('support.bot.action.manageAddresses'), url: '/account/addresses', icon: 'addresses' }],
    }
  }

  // ── Product / availability ────────────────────────────────────────────────
  if (m.includes('product') || m.includes('available') || m.includes('stock') || m.includes('price')) {
    return {
      type: 'nav',
      text: t('support.bot.products'),
      links: [
        { label: t('support.bot.action.browseProducts'), url: '/products', icon: 'orders' },
        { label: t('support.bot.action.talkToAgent'), query: 'connect to agent' },
      ],
    }
  }

  // ── Connect to agent ──────────────────────────────────────────────────────
  if (
    m.includes('agent') ||
    m.includes('human') ||
    m.includes('person') ||
    m.includes('support') ||
    m.includes('help me') ||
    m.includes('talk to')
  ) {
    return {
      type: 'text_actions',
      text: t('support.bot.connectAgent'),
      actions: [{ label: t('support.bot.action.connectToAgent'), query: '__connect_agent__' }],
    }
  }

  // ── Greeting ──────────────────────────────────────────────────────────────
  if (m.includes('hello') || m.includes('hi') || m.includes('hey') || m.includes('hiya')) {
    return {
      type: 'chips',
      text: t('support.bot.greeting', { name: botName }),
      chips: [
        { label: t('support.bot.action.trackMyOrder'), query: 'track my order' },
        { label: t('support.bot.action.myOrders'), query: 'all my orders' },
        { label: t('support.bot.action.cancelOrder'), query: 'cancel an order' },
        { label: t('support.bot.action.returnRefund'), query: 'return an order' },
        { label: t('support.bot.action.paymentStatus'), query: 'payment status' },
        { label: t('support.bot.action.talkToAgent'), query: 'connect to agent' },
      ],
    }
  }

  // ── Fallback ──────────────────────────────────────────────────────────────
  return {
    type: 'text_actions',
    text: t('support.bot.fallback'),
    actions: [
      { label: t('support.bot.action.myOrders'), url: '/account/orders' },
      { label: t('support.bot.action.trackMyOrder'), query: 'track my order' },
      { label: t('support.bot.action.talkToAgent'), query: 'connect to agent' },
    ],
  }
}

// Legacy plain-text fallback used by the live-mode DB insert (still works for basic replies)
export function getBotReply(msg: string, orders: SupportOrder[], history: HistoryMessage[], t: Translate): string {
  const payload = getBotPayload(msg, orders, history, t)
  return JSON.stringify(payload)
}
