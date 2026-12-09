import type { NodeResult } from '../types'
import { dryOut, failWith, inToolMode, isDry, out, runTool, safely, sendGate, text, toolResult } from './apps-shared'
import { sendOnce } from './send-once'
import type { NodeContext, NodeExecutor } from './types'

// Jeffi Stores (service node): the store's orders, products, carts, payment and review links, support tickets, and the owner's
// own store. Every operation is one of the agent's store or owner tools, called through invokeTool, so its checks, quotas, consent
// gates and audit row apply as for the agent's own call; the node maps fields to arguments and puts the result into one exit.

const PRIORITIES = ['low', 'medium', 'high', 'urgent']
const OWNER_PAGES = ['dashboard', 'setup', 'kyb', 'wallet', 'plans', 'whatsapp', 'domains', 'support']
const EXTRAS: Record<string, string> = { checklist: 'getSetupChecklist', kyb: 'getKybStatus', wallet: 'getWalletStatus', plans: 'getPlanOptions' }

/**
 * A store tool reads its order and cart from the references of the run's trigger data (order, checkout). An operation that is
 * given one reads that instead, still checked against the contact's phone like a real job's.
 */
function withRefs(ctx: NodeContext): NodeContext {
  const c = ctx.config
  const refs: Record<string, string> = {}
  const order = text(c.order, 40).replace(/^#/, '')
  const checkout = text(c.checkout, 80)
  if (order) refs.order = order
  if (checkout) refs.checkout = checkout
  if (!Object.keys(refs).length) return ctx
  const t = ctx.run.context.trigger
  return { ...ctx, run: { ...ctx.run, context: { ...ctx.run.context, trigger: { ...t, data: { ...(t.data ?? {}), ...refs } } } } }
}

const limitOf = (v: unknown, max: number): number => {
  const n = Number(v)
  return Number.isInteger(n) ? Math.min(max, Math.max(1, n)) : 5
}

const list = (v: unknown): string[] => (Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : []).map(x => String(x).trim()).filter(Boolean)

/** A read: the tool's data as the item. */
async function read(ctx: NodeContext, tool: string, args: Record<string, unknown>, extra?: (data: Record<string, unknown>) => Record<string, unknown>): Promise<NodeResult> {
  const r = await runTool(withRefs(ctx), tool, args)
  if (!r.ok) return failWith(r.error ?? 'failed')
  const data = (r.data ?? {}) as Record<string, unknown>
  return out({ ok: true, ...data, ...(extra ? extra(data) : {}) })
}

/** A write: nothing happens on a dry run. */
async function write(ctx: NodeContext, op: string, tool: string, args: Record<string, unknown>): Promise<NodeResult> {
  if (isDry(ctx)) return dryOut(op, args)
  return toolResult(await runTool(withRefs(ctx), tool, args))
}

/** A message to the customer: nothing goes on a dry run, the engine's channel gate applies, and a replayed step does not send twice (send-once.ts). */
async function send(ctx: NodeContext, op: string, tool: string, args: Record<string, unknown>): Promise<NodeResult> {
  if (isDry(ctx)) return dryOut(op, args)
  const blocked = await sendGate(ctx)
  if (blocked) return blocked
  return sendOnce(ctx, { channel: 'other', replayed: out({ ok: true, replayed: true }), unconfirmed: failWith('send_unconfirmed') }, async () => toolResult(await runTool(withRefs(ctx), tool, args)))
}

async function getOrder(ctx: NodeContext): Promise<NodeResult> {
  const r = await runTool(withRefs(ctx), 'getOrder', {})
  if (r.ok) return out({ ok: true, found: true, ...(r.data ?? {}) })
  // No order for this number is an answer, not a failure: the item says so for an If.
  if (r.error === 'no_order' || r.error === 'no_job') return out({ ok: true, found: false, error: r.error })
  return failWith(r.error ?? 'failed')
}

async function codAnswer(ctx: NodeContext): Promise<NodeResult> {
  const v = String(ctx.config.confirmed ?? '').trim().toLowerCase()
  if (!['yes', 'true', 'no', 'false'].includes(v)) return failWith('invalid_answer')
  const note = text(ctx.config.note, 300)
  return write(ctx, 'confirm_cod', 'confirmCodOrder', { confirmed: v === 'yes' || v === 'true', ...(note ? { note } : {}) })
}

async function ownerStatus(ctx: NodeContext): Promise<NodeResult> {
  const r = await runTool(ctx, 'getStoreStatus', {})
  if (!r.ok) return failWith(r.error ?? 'failed')
  const extras: Record<string, unknown> = {}
  await Promise.all(
    list(ctx.config.include)
      .filter(k => EXTRAS[k])
      .map(async k => {
        const x = await runTool(ctx, EXTRAS[k], {})
        extras[k] = x.ok ? x.data ?? {} : null
        if (!x.ok) extras[`${k}Error`] = x.error ?? 'failed'
      }),
  )
  return out({ ok: true, ...(r.data ?? {}), ...extras })
}

const HANDLERS: Record<string, (ctx: NodeContext) => Promise<NodeResult>> = {
  'order.get': getOrder,
  'order.search': ctx => read(ctx, 'findOrders', { limit: limitOf(ctx.config.limit, 10) }, d => ({ count: Array.isArray(d.orders) ? d.orders.length : 0 })),
  'order.track': ctx => {
    const order = text(ctx.config.order, 40).replace(/^#/, '')
    return read(ctx, 'trackShipment', order ? { order_number: order } : {})
  },
  'order.confirm_cod': codAnswer,
  'product.get': ctx => {
    const product = text(ctx.config.product, 120)
    return product ? read(ctx, 'getProduct', { product_id: product }) : Promise.resolve(failWith('no_product'))
  },
  'product.search': ctx => {
    const query = text(ctx.config.query, 200)
    if (!query) return Promise.resolve(failWith('no_query'))
    return read(ctx, 'searchProducts', { query, limit: limitOf(ctx.config.limit, 8) }, d => {
      const count = Array.isArray(d.products) ? d.products.length : 0
      return { count, found: count > 0 }
    })
  },
  'product.send_link': ctx => {
    const product = text(ctx.config.product, 120)
    return product ? send(ctx, 'send_link', 'sendProductLink', { product_id: product }) : Promise.resolve(failWith('no_product'))
  },
  'checkout.get_abandoned': ctx => read(ctx, 'getAbandonedCheckout', {}),
  // A cart reminder is a marketing template on WhatsApp, which workflows never send: it goes by SMS. An agent may pick WhatsApp
  // when the customer asked for the link (the tool still checks consent and the marketing opt-out).
  'checkout.send_link': ctx => send(ctx, 'send_link', 'sendCheckoutLink', { channel: inToolMode(ctx) && ctx.config.via === 'whatsapp' ? 'whatsapp' : 'sms' }),
  'payment_link.create': ctx => send(ctx, 'create', 'sendPaymentLink', {}),
  'review.request': ctx => {
    const product = text(ctx.config.product, 60)
    return send(ctx, 'request', 'sendReviewLink', product ? { product_id: product } : {})
  },
  'review.get_status': ctx => read(ctx, 'getReviewStatus', {}),
  'review.record_rating': ctx => {
    const rating = Math.round(Number(ctx.config.rating))
    if (!(rating >= 1 && rating <= 5)) return Promise.resolve(failWith('invalid_rating'))
    const comment = text(ctx.config.comment, 600)
    return write(ctx, 'record_rating', 'recordRating', { rating, ...(comment ? { comment } : {}) })
  },
  'support_ticket.create': ctx => {
    const summary = text(ctx.config.summary, 1500)
    if (!summary) return Promise.resolve(failWith('no_summary'))
    const priority = text(ctx.config.priority, 10).toLowerCase()
    return write(ctx, 'create', 'createSupportTicket', { summary, ...(PRIORITIES.includes(priority) ? { priority } : {}) })
  },
  'store.get_info': ctx => read(ctx, 'getStoreInfo', {}),
  'store.get_status': ownerStatus,
  'store.check_delivery': ctx => {
    const pincode = text(ctx.config.pincode, 10)
    return /^\d{6}$/.test(pincode) ? read(ctx, 'checkDelivery', { pincode }) : Promise.resolve(failWith('invalid_pincode'))
  },
  'store.send_link': ctx => {
    const page = text(ctx.config.page, 20)
    return OWNER_PAGES.includes(page) ? send(ctx, 'send_link', 'sendOwnerLink', { page }) : Promise.resolve(failWith('invalid_page'))
  },
  'store.create_owner_ticket': ctx => {
    const summary = text(ctx.config.summary, 500)
    return summary ? write(ctx, 'create_owner_ticket', 'createOwnerTicket', { summary }) : Promise.resolve(failWith('no_summary'))
  },
}

export const jeffiStores: NodeExecutor = {
  execute: safely(async ctx => {
    const handler = HANDLERS[`${String(ctx.config.resource ?? 'order')}.${String(ctx.config.operation ?? 'get')}`]
    return handler ? handler(ctx) : failWith('unknown_operation')
  }),
}
