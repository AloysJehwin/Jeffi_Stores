import 'server-only'
import { gstinOf } from '@jeffi/gst'
import { queryMany, queryOne } from '@/lib/shared/db'
import type { AdminJWTPayload } from '@/lib/auth/jwt'
import { getStoreIdentity } from '@/lib/catalog/site-controls'
import { DriveError } from '@/lib/drive/files'
import { InsufficientStockError } from '@/lib/orders/inventory-deduct'
import { assignmentsOf, createOfflineInvoice, OfflineInvoiceError, type OfflineInvoiceData } from '@/lib/orders/offline-invoice'
import { phone10 } from '@/lib/orders/by-phone'
import { createQrIntent, QrIntentError } from '@/lib/payments/qr-intents'
import { actorOf } from '@/lib/admin/draft-locks'
import type { AgentRef } from '@/lib/support/admin'
import { postMessage } from '@/lib/support/messages'
import type { SessionRow } from '@/lib/support/sessions'
import { loadMatch } from '@/lib/support/inbox/catalog'
import { chatPhone, inIndia, inr, windowOf } from '@/lib/support/inbox/common'
import { buildOpsContext } from '@/lib/support/inbox/context'
import { InboxError, windowClosed } from '@/lib/support/inbox/errors'
import { attachmentOf, storeChatFile } from '@/lib/support/inbox/files'
import type { OpsContext } from '@/lib/support/inbox-types'
import { boughtUnits, type SoldUnit } from '@/lib/catalog/bought-unit'
import { buyableQuantity } from '@/lib/catalog/selling-unit'
import { lineFactor } from '@/lib/documents/invoice-line-items'
import { sellingUnitPrice } from '@jeffi/api-contracts/src/selling-units'
import { unitSymbol } from '@jeffi/api-contracts/src/unit-symbol'
import { sendOrderPaidDocuments } from './paid'
import { takeChat } from './documents'

// Sell from the chat. Every step is a staff click; prices are always the catalog's (never typed, never the customer's words).
// Orders are made by the same offline-invoice code the admin's invoice and cash-sale screens use; the QR-first sale is a
// qr-intents invoice, whose order is created only when the payment lands.

export interface SellItem {
  productId: string
  variantId?: string | null
  qty: number
  /** The unit an earlier order was sold in. None: one piece, or the pack of a product sold only in packs. */
  unit?: string | null
  /** Only for the "unavailable" note when the catalog no longer knows the product. */
  name?: string
}

export interface CartLine {
  productId: string
  variantId: string | null
  name: string
  qty: number
  /** ₹ for one of `unit` (one piece when there is none), GST included, as the catalog sells it right now. */
  unitPrice: number
  lineTotal: number
  unit?: SoldUnit
}

export interface CartPreview {
  lines: CartLine[]
  skipped: Array<{ name: string; reason: string }>
  total: number
}

const round2 = (n: number) => Math.round(n * 100) / 100
const MAX_LINES = 50

/** The cart at today's catalog prices; items that are inactive, unknown or out of stock are skipped and named. */
export async function priceCart(items: SellItem[]): Promise<CartPreview> {
  const merged = new Map<string, SellItem>()
  for (const i of items) {
    const key = `${i.productId}:${i.variantId ?? ''}:${i.unit ?? ''}`
    const prev = merged.get(key)
    merged.set(key, prev ? { ...prev, qty: prev.qty + i.qty } : { ...i })
  }
  const lines: CartLine[] = []
  const skipped: CartPreview['skipped'] = []
  const wanted = [...merged.values()].slice(0, MAX_LINES)
  const bought = await boughtUnits(wanted.map(i => ({ productId: i.productId, variantId: i.variantId, buyUnit: i.unit })))
  for (const [k, i] of wanted.entries()) {
    const m = await loadMatch(i.productId, i.variantId ?? null)
    if (!m) skipped.push({ name: i.name || 'An item', reason: 'no longer in the catalogue' })
    else if (/out/i.test(m.stockStatus)) skipped.push({ name: m.name, reason: 'out of stock' })
    else {
      const { unit, chosen } = bought[k]
      const qty = unit && chosen ? buyableQuantity(i.qty, unit) : i.qty
      const unitPrice = unit ? round2(sellingUnitPrice(m.price, unit.factor)) : m.price
      lines.push({ productId: m.productId, variantId: m.variantId, name: m.name, qty, unitPrice, lineTotal: round2(unitPrice * qty), ...(unit && { unit }) })
    }
  }
  return { lines, skipped, total: round2(lines.reduce((n, l) => n + l.lineTotal, 0)) }
}

type Customer = NonNullable<OpsContext['customer']>

async function customerOf(session: SessionRow): Promise<{ customer: Customer; phone: string }> {
  const customer = (await buildOpsContext(session)).customer
  if (!customer?.id) throw new InboxError('Save the customer first', 409)
  const phone = customer.phone || (await chatPhone(session)) || ''
  return { customer, phone }
}

/** The customer's last real order's lines, priced at the catalog now. */
export async function reorderPreview(session: SessionRow): Promise<CartPreview & { orderNumber: string }> {
  const { customer, phone } = await customerOf(session)
  const p10 = phone10(phone)
  const last = await queryOne<{ id: string; order_number: string }>(
    `SELECT id::text, order_number FROM orders
      WHERE draft_of_id IS NULL AND status NOT IN ('cancelled', 'draft', 'returned') AND (user_id = $1::uuid OR ($2 <> '' AND right(regexp_replace(COALESCE(customer_phone, ''), '\\D', '', 'g'), 10) = $2))
      ORDER BY created_at DESC LIMIT 1`,
    [customer.id, p10.length === 10 ? p10 : '']
  )
  if (!last) throw new InboxError('This customer has no earlier order to repeat', 404)
  const rows = await queryMany<{ product_id: string | null; variant_id: string | null; quantity: string; buy_unit: string | null; product_name: string }>(
    `SELECT product_id::text, variant_id::text, quantity::text, buy_unit, product_name FROM order_items WHERE order_id = $1 AND is_digital IS NOT TRUE ORDER BY created_at, id`,
    [last.id]
  )
  const skippedCustom = rows.filter(r => !r.product_id).map(r => ({ name: r.product_name, reason: 'a custom line, add it by hand' }))
  const cart = await priceCart(rows.filter(r => r.product_id).map(r => ({ productId: r.product_id!, variantId: r.variant_id, qty: Number(r.quantity) || 1, unit: r.buy_unit, name: r.product_name })))
  return { ...cart, skipped: [...cart.skipped, ...skippedCustom], orderNumber: last.order_number }
}

async function invoiceLines(lines: CartLine[]) {
  const products = await queryMany<{ id: string; name: string; sku: string | null; gst: number; hsn_code: string | null }>(
    `SELECT id::text, name, sku, COALESCE(gst_percentage, 18)::float AS gst, hsn_code FROM products WHERE id = ANY($1::uuid[])`,
    [[...new Set(lines.map(l => l.productId))]]
  )
  const variantIds = lines.map(l => l.variantId).filter((v): v is string => !!v)
  const variants = variantIds.length ? await queryMany<{ id: string; variant_name: string; sku: string | null }>(`SELECT id::text, variant_name, sku FROM product_variants WHERE id = ANY($1::uuid[])`, [variantIds]) : []
  return lines.map(l => {
    const p = products.find(x => x.id === l.productId)
    const v = l.variantId ? variants.find(x => x.id === l.variantId) : null
    if (!p) throw new InboxError(`${l.name} is no longer in the catalogue`, 409)
    const unit = { sell_unit_factor: l.unit?.factor ?? 1, sell_unit_dimension: l.unit?.dimension ?? null, buy_unit: l.unit?.unit ?? null }
    // An invoice multiplies a pack of pieces out itself, from the price of one piece.
    const pieces = lineFactor({ product_id: p.id, ...unit })
    return {
      product_id: p.id,
      variant_id: v?.id ?? null,
      product_name: p.name,
      product_sku: v?.sku ?? p.sku,
      variant_name: v?.variant_name ?? null,
      hsn_code: p.hsn_code,
      gst_rate: p.gst,
      unit_price: pieces > 1 ? round2(l.unitPrice / pieces) : l.unitPrice,
      quantity: l.qty,
      discount_pct: 0,
      ...unit,
    }
  })
}

async function invoiceData(session: SessionRow, lines: CartLine[], paymentMode: string, extra: Record<string, unknown> = {}) {
  const { customer, phone } = await customerOf(session)
  const addr = await queryOne<any>(`SELECT address_line1, address_line2, city, state, postal_code FROM addresses WHERE user_id = $1 ORDER BY is_default DESC NULLS LAST, created_at DESC LIMIT 1`, [customer.id])
  const data = {
    customerName: customer.name,
    customerPhone: phone,
    customerEmail: customer.email ?? '',
    customerId: customer.id,
    addressLine1: addr?.address_line1 ?? '',
    addressLine2: addr?.address_line2 ?? null,
    city: addr?.city ?? '',
    state: addr?.state ?? '',
    postalCode: addr?.postal_code ?? '',
    // As on the orders they place themselves: in India only what is written as a GSTIN.
    buyerGstin: (await inIndia()) ? gstinOf(customer.gstin) : (customer.gstin ?? null),
    notes: 'Created from a WhatsApp chat',
    items: await invoiceLines(lines),
    paymentMode,
    ...extra,
  }
  return { customer, data: data as OfflineInvoiceData }
}

function cartFor(p: CartPreview): CartLine[] {
  if (p.skipped.length) throw new InboxError(`Remove ${p.skipped.map(s => `${s.name} (${s.reason})`).join(', ')} from the order first`, 409)
  if (!p.lines.length) throw new InboxError('Add at least one product', 400)
  return p.lines
}

function invoiceFailure(e: unknown): never {
  if (e instanceof OfflineInvoiceError) throw new InboxError(e.message, e.status)
  if (e instanceof InsufficientStockError) throw new InboxError(e.message, 409)
  throw e
}

export interface ChatOrderResult {
  orderId: string
  orderNumber: string
  invoiceNumber: string | null
  total: number
  /** The order summary went into the chat (unpaid orders, window open). */
  posted: boolean
  /** Cash sale: which documents reached the chat. */
  documents?: { invoice: boolean; receipt: boolean }
}

/** An unpaid order ('unpaid': invoice on credit) or a cash sale ('cash': paid now) for the chat's customer, at catalog prices. */
export async function createChatOrder(ctx: { session: SessionRow; admin: AdminJWTPayload; agent: AgentRef }, input: { items: SellItem[]; mode: 'unpaid' | 'cash' }): Promise<ChatOrderResult> {
  const { session, admin, agent } = ctx
  const lines = cartFor(await priceCart(input.items))
  const { customer, data } = await invoiceData(session, lines, input.mode === 'cash' ? 'cash' : 'credit')
  const actor = actorOf(admin)
  // Every check first, nothing kept: short stock must not leave a draft behind in a chat sale.
  const dry = await createOfflineInvoice(data, assignmentsOf({}), { actor, dryRun: true }).catch(invoiceFailure)
  if (dry.saveAsDraft) throw new InboxError(`Not enough stock: ${dry.insufficientItems.join('; ')}`, 409)
  const r = await createOfflineInvoice(data, assignmentsOf({}), { actor }).catch(invoiceFailure)
  await queryOne(`UPDATE orders SET user_id = $1 WHERE id = $2 AND user_id IS NULL`, [customer.id, r.orderId]).catch(() => null)
  // An offline invoice is a counter sale ('delivered'); an unpaid chat order is shipped, like a quotation converted with delivery.
  if (input.mode === 'unpaid') await queryOne(`UPDATE orders SET status = 'processing', needs_delivery = true WHERE id = $1 AND status = 'delivered'`, [r.orderId])

  const out: ChatOrderResult = { orderId: r.orderId, orderNumber: r.orderNumber, invoiceNumber: r.invoiceNumber, total: r.totalAmount, posted: false }
  if (input.mode === 'cash') {
    out.documents = await sendOrderPaidDocuments({ session, agent }, r.orderId).catch(() => ({ invoice: false, receipt: false }))
    return out
  }
  // Only an open window takes a free message; otherwise the order waits and a payment link template can follow.
  if (windowOf(session).open) {
    const taken = await takeChat(session, agent)
    const text = [`Order #${r.orderNumber} · ${inr(r.totalAmount)}`, ...lines.map(l => `${l.name} × ${l.qty}${l.unit ? ` ${unitSymbol(l.unit.display_label ?? l.unit.unit, l.unit.dimension)}` : ''}`)].join('\n')
    await postMessage({ session: taken, sender: 'admin', adminId: agent.adminId, text, entityType: 'order', entityId: r.orderId })
    out.posted = true
  }
  return out
}

async function qrImage(url: string): Promise<{ bytes: Buffer; mime: string }> {
  const m = /^data:(image\/[a-z+.-]+);base64,(.*)$/is.exec(url)
  if (m) return { mime: m[1], bytes: Buffer.from(m[2], 'base64') }
  const res = await fetch(url, { signal: AbortSignal.timeout(8000), cache: 'no-store' })
  const mime = (res.headers.get('content-type') || 'image/png').split(';')[0].trim()
  if (!res.ok) throw new InboxError('The UPI QR could not be fetched', 502)
  return { mime, bytes: Buffer.from(await res.arrayBuffer()) }
}

/** QR-first: a one-time UPI QR for the cart goes into the chat; the invoice is created when Razorpay confirms the payment. */
export async function qrFirstSale(ctx: { session: SessionRow; admin: AdminJWTPayload; agent: AgentRef }, input: { items: SellItem[] }) {
  const { session, admin, agent } = ctx
  if (!windowOf(session).open) throw windowClosed()
  const lines = cartFor(await priceCart(input.items))
  const { data } = await invoiceData(session, lines, 'upi_qr', { waChatId: session.id })
  let made: Awaited<ReturnType<typeof createQrIntent>>
  try {
    made = await createQrIntent({ kind: 'invoice', payload: data, actor: { adminId: admin.adminId, role: admin.role, scopes: admin.scopes ?? [] } })
  } catch (e) {
    if (e instanceof QrIntentError) throw new InboxError(e.message, e.status)
    throw e
  }
  const img = await qrImage(made.qrImageUrl)
  const taken = await takeChat(session, agent)
  let file
  try {
    file = await storeChatFile(taken, agent.adminId, { bytes: img.bytes, name: `UPI-QR-${made.intentId.slice(0, 8)}.${img.mime.includes('jpeg') ? 'jpg' : 'png'}`, mime: img.mime })
  } catch (e) {
    if (e instanceof DriveError) throw new InboxError(e.message, e.status)
    throw e
  }
  const store = await getStoreIdentity().then(i => i.name).catch(() => 'the store')
  const message = await postMessage({
    session: taken,
    sender: 'admin',
    adminId: agent.adminId,
    text: `Scan to pay ${inr(made.amount)} to ${store} (UPI). Open any UPI app, scan this QR and pay; your invoice follows here once the payment is received. The QR works for 15 minutes.`,
    attachments: [attachmentOf(file)],
    entityType: 'payment_intent',
    entityId: made.intentId,
  })
  return { intentId: made.intentId, amount: made.amount, expiresAt: made.expiresAt, message }
}

export interface OrderActionInfo {
  id: string
  number: string
  status: string
  paymentStatus: string | null
  source: string | null
  total: number
  awb: string | null
  trackingUrl: string | null
  items: Array<{ id: string; productId: string | null; name: string; variantName: string | null; qty: number }>
  addressRequest: { id: string; text: string } | null
  returnRequest: { id: string; status: string; type: string; rvpAwb: string | null } | null
}

/** What the order-actions panel needs about one of this customer's orders (the ids the endpoints ask for). */
export async function orderActionInfo(session: SessionRow, orderId: string): Promise<OrderActionInfo> {
  if (!/^[0-9a-f-]{36}$/i.test(orderId) || !(await buildOpsContext(session)).orders.some(o => o.id === orderId)) throw new InboxError('Order not found for this customer', 404)
  const o = await queryOne<any>(`SELECT id::text, order_number, status, payment_status, source, total_amount::float AS total, awb_number, tracking_url FROM orders WHERE id = $1`, [orderId])
  if (!o) throw new InboxError('Order not found', 404)
  const [items, addr, ret] = await Promise.all([
    queryMany<any>(`SELECT id::text, product_id::text, product_name, variant_name, quantity::float AS qty FROM order_items WHERE order_id = $1 ORDER BY created_at, id`, [orderId]),
    queryOne<any>(`SELECT id::text, new_address_snapshot AS a FROM address_change_requests WHERE order_id = $1 AND status = 'pending' ORDER BY created_at DESC LIMIT 1`, [orderId]).catch(() => null),
    queryOne<any>(`SELECT id::text, status, type, rvp_awb_number FROM return_requests WHERE order_id = $1 AND status NOT IN ('rejected', 'completed') ORDER BY created_at DESC LIMIT 1`, [orderId]).catch(() => null),
  ])
  return {
    id: o.id,
    number: o.order_number,
    status: o.status,
    paymentStatus: o.payment_status ?? null,
    source: o.source ?? null,
    total: o.total,
    awb: o.awb_number ?? null,
    trackingUrl: o.tracking_url ?? null,
    items: items.map(i => ({ id: i.id, productId: i.product_id ?? null, name: i.product_name, variantName: i.variant_name ?? null, qty: i.qty })),
    addressRequest: addr ? { id: addr.id, text: [addr.a?.address_line1, addr.a?.city, addr.a?.postal_code].filter(Boolean).join(', ') } : null,
    returnRequest: ret ? { id: ret.id, status: ret.status, type: ret.type, rvpAwb: ret.rvp_awb_number ?? null } : null,
  }
}
