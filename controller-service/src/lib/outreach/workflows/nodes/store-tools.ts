import type { InvokeOutcome } from '../../agent/invoke'
import { noteRefusal } from '../../send-refusal'
import type { NodeResult } from '../types'
import { sendOnce } from './send-once'
import { callTool, fromTool } from './shared'
import type { NodeContext, NodeExecutor } from './types'

// Friendly nodes over one store tool each. They go through callTool (invokeTool), so the tool's own checks, quotas,
// consent gates, audit and test mode apply exactly as for an agent's call; the node only maps fields to arguments and
// the result to an exit. The tool names are listed in graph.ts so the run may call them.

const VAR_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,39}$/
const BLOCKED = new Set(['__proto__', 'constructor', 'prototype'])
const str = (v: unknown, n: number): string => String(v ?? '').trim().slice(0, n)

/** The tool's outcome as ok / error, with its data kept under {{vars.<name>}} when a name is given. */
function result(ctx: NodeContext, out: InvokeOutcome): NodeResult {
  const r = fromTool(out)
  const name = str(ctx.config.name, 40)
  if (r.kind === 'next' && out.ok && VAR_NAME.test(name) && !BLOCKED.has(name)) return { ...r, vars: { [name]: out.data ?? {} } }
  return r
}

const error = (code: string): NodeResult => ({ kind: 'next', port: 'error', output: { ok: false, error: code } })

/** A node whose arguments come from `args(ctx)`; a string back is a missing-field code and takes the error exit. */
const wrap = (tool: string, args: (ctx: NodeContext) => Record<string, unknown> | string, sends = false): NodeExecutor => ({
  async execute(ctx) {
    const a = args(ctx)
    if (typeof a === 'string') return error(a)
    const run = async () => result(ctx, await callTool(ctx, tool, a))
    // A tool that sends a message must not send it twice when a crash replays the step (see send-once.ts).
    return sends ? sendOnce(ctx, { channel: 'other', replayed: { kind: 'next', port: 'ok', output: { ok: true, replayed: true } } }, run) : run()
  },
})

export const storePaymentLink = wrap('sendPaymentLink', () => ({}), true)

export const storeReviewRequest = wrap('sendReviewLink', ctx => {
  const product = str(ctx.config.product, 60)
  return product ? { product_id: product } : {}
}, true)

export const storeTrackShipment = wrap('trackShipment', ctx => {
  const order = str(ctx.config.order, 40).replace(/^#/, '')
  return order ? { order_number: order } : {}
})

export const storeProductLink = wrap('sendProductLink', ctx => {
  const product = str(ctx.config.product, 120)
  return product ? { product_id: product } : 'no_product'
}, true)

// A cart reminder is a marketing template on WhatsApp, so a workflow sends it by SMS only.
const cartSms = wrap('sendCheckoutLink', () => ({ channel: 'sms' }), true)
export const storeCheckoutLink: NodeExecutor = {
  execute: async ctx => (ctx.config.via === 'whatsapp' ? error(noteRefusal('cart/abandoned', 'not_utility')!) : cartSms.execute(ctx)),
}

export const storeCodConfirm = wrap('confirmCodOrder', ctx => {
  const v = String(ctx.config.confirmed ?? '').trim().toLowerCase()
  if (!['yes', 'true', 'no', 'false'].includes(v)) return 'invalid_answer'
  const note = str(ctx.config.note, 300)
  return { confirmed: v === 'yes' || v === 'true', ...(note ? { note } : {}) }
})

const PRIORITIES = ['low', 'medium', 'high', 'urgent']
export const supportTicket = wrap('createSupportTicket', ctx => {
  const summary = str(ctx.config.summary, 1500)
  if (!summary) return 'no_summary'
  const priority = str(ctx.config.priority, 10).toLowerCase()
  return { summary, ...(PRIORITIES.includes(priority) ? { priority } : {}) }
})

/** found when something matches, none when the search is empty, error when the tool refuses. */
export const storeProductSearch: NodeExecutor = {
  async execute(ctx) {
    const query = str(ctx.config.query, 200)
    if (!query) return error('no_query')
    const raw = Number(ctx.config.limit)
    const limit = Number.isInteger(raw) ? Math.min(8, Math.max(1, raw)) : 5
    const out = await callTool(ctx, 'searchProducts', { query, limit })
    if (!out.ok) return fromTool(out)
    const products = (out.data as { products?: unknown } | undefined)?.products
    const count = Array.isArray(products) ? products.length : 0
    const r = result(ctx, out)
    if (r.kind !== 'next') return r
    return { ...r, port: count > 0 ? 'found' : 'none', output: { ...(r.output ?? {}), count } }
  },
}
