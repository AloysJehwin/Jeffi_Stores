import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ callTool: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/nodes/send-once', () => ({ sendOnce: (_ctx: unknown, _o: unknown, send: () => Promise<unknown>) => send() }))
vi.mock('@controller/lib/outreach/workflows/nodes/shared', () => ({
  callTool: (...a: unknown[]) => h.callTool(...a),
  fromTool: (out: any) => (out.ok ? { kind: 'next', port: 'ok', output: { ok: true, ...(out.data ?? {}) } } : { kind: 'next', port: 'error', output: { ok: false, error: out.error ?? 'failed' } }),
}))

import {
  storeCheckoutLink,
  storeCodConfirm,
  storePaymentLink,
  storeProductLink,
  storeProductSearch,
  storeReviewRequest,
  storeTrackShipment,
  supportTicket,
} from '@controller/lib/outreach/workflows/nodes/store-tools'
import { graphTools } from '@controller/lib/outreach/workflows/graph'
import { NODE_MANIFEST, nodePorts } from '@controller/lib/outreach/workflows/node-manifest'
import { validateGraph } from '@controller/lib/outreach/workflows/validate'

const ctx = (config: Record<string, unknown>) => ({ config, node: { id: 'n' } }) as any
const ok = (data: Record<string, unknown> = {}) => h.callTool.mockResolvedValueOnce({ status: 200, ok: true, data })
const refused = (error: string) => h.callTool.mockResolvedValueOnce({ status: 200, ok: false, error })
const lastCall = () => h.callTool.mock.calls.at(-1)!

beforeEach(() => vi.clearAllMocks())

describe('the wrappers run exactly their tool, through callTool', () => {
  it('store.payment_link', async () => {
    ok({ sent: true, mode: 'sent', order: 'JS-1' })
    expect(await storePaymentLink.execute(ctx({}))).toEqual({ kind: 'next', port: 'ok', output: { ok: true, sent: true, mode: 'sent', order: 'JS-1' } })
    expect(lastCall().slice(1)).toEqual(['sendPaymentLink', {}])
    refused('not_unpaid')
    expect(await storePaymentLink.execute(ctx({}))).toEqual({ kind: 'next', port: 'error', output: { ok: false, error: 'not_unpaid' } })
  })

  it('store.review_request sends the product when one is given', async () => {
    ok({ sent: true })
    expect(await storeReviewRequest.execute(ctx({ product: ' p-7 ' }))).toMatchObject({ port: 'ok' })
    expect(lastCall().slice(1)).toEqual(['sendReviewLink', { product_id: 'p-7' }])
    ok({ sent: true })
    await storeReviewRequest.execute(ctx({ product: '' }))
    expect(lastCall().slice(1)).toEqual(['sendReviewLink', {}])
    refused('already_reviewed')
    expect(await storeReviewRequest.execute(ctx({}))).toMatchObject({ port: 'error', output: { error: 'already_reviewed' } })
  })

  it('store.track_shipment tracks an order, or the run’s own, and keeps the result under the name', async () => {
    ok({ order: 'JS-1', status: 'in_transit', edd: '2026-12-05' })
    const r: any = await storeTrackShipment.execute(ctx({ order: '#JS-1', name: 'tracking' }))
    expect(lastCall().slice(1)).toEqual(['trackShipment', { order_number: 'JS-1' }])
    expect(r).toMatchObject({ port: 'ok', vars: { tracking: { order: 'JS-1', status: 'in_transit', edd: '2026-12-05' } }, output: { ok: true, status: 'in_transit' } })
    ok({})
    expect(((await storeTrackShipment.execute(ctx({ order: '' }))) as any).vars).toBeUndefined()
    expect(lastCall().slice(1)).toEqual(['trackShipment', {}])
  })

  it('keeps no var for a bad name, a prototype name, or a refusal', async () => {
    ok({ a: 1 })
    expect(((await storeTrackShipment.execute(ctx({ name: 'bad name' }))) as any).vars).toBeUndefined()
    ok({ a: 1 })
    expect(((await storeTrackShipment.execute(ctx({ name: '__proto__' }))) as any).vars).toBeUndefined()
    refused('no_order')
    expect(await storeTrackShipment.execute(ctx({ name: 'tracking' }))).toEqual({ kind: 'next', port: 'error', output: { ok: false, error: 'no_order' } })
  })

  it('store.product_link needs a product', async () => {
    expect(await storeProductLink.execute(ctx({ product: ' ' }))).toEqual({ kind: 'next', port: 'error', output: { ok: false, error: 'no_product' } })
    expect(h.callTool).not.toHaveBeenCalled()
    ok({ sent: true })
    await storeProductLink.execute(ctx({ product: 'mug' }))
    expect(lastCall().slice(1)).toEqual(['sendProductLink', { product_id: 'mug' }])
    refused('window_closed')
    expect(await storeProductLink.execute(ctx({ product: 'mug' }))).toMatchObject({ port: 'error', output: { error: 'window_closed' } })
  })

  it('store.checkout_link goes by SMS, and refuses an old WhatsApp setting as marketing', async () => {
    ok()
    await storeCheckoutLink.execute(ctx({}))
    expect(lastCall().slice(1)).toEqual(['sendCheckoutLink', { channel: 'sms' }])
    h.callTool.mockClear()
    expect(await storeCheckoutLink.execute(ctx({ via: 'whatsapp' }))).toMatchObject({ port: 'error', output: { error: expect.stringContaining('cart/abandoned') } })
    expect(h.callTool).not.toHaveBeenCalled()
  })

  it('store.cod_confirm records yes or no with the note', async () => {
    ok({ recorded: true, confirmed: true })
    await storeCodConfirm.execute(ctx({ confirmed: 'yes', note: ' fine ' }))
    expect(lastCall().slice(1)).toEqual(['confirmCodOrder', { confirmed: true, note: 'fine' }])
    ok({ recorded: true })
    await storeCodConfirm.execute(ctx({ confirmed: 'NO' }))
    expect(lastCall().slice(1)).toEqual(['confirmCodOrder', { confirmed: false }])
    ok({ recorded: true })
    await storeCodConfirm.execute(ctx({ confirmed: 'true' }))
    expect(lastCall().slice(1)[1]).toEqual({ confirmed: true })
    h.callTool.mockClear()
    expect(await storeCodConfirm.execute(ctx({ confirmed: 'maybe' }))).toMatchObject({ port: 'error', output: { error: 'invalid_answer' } })
    expect(await storeCodConfirm.execute(ctx({ confirmed: '' }))).toMatchObject({ port: 'error', output: { error: 'invalid_answer' } })
    expect(h.callTool).not.toHaveBeenCalled()
  })

  it('support.ticket opens a ticket with the summary and a known priority', async () => {
    ok({ ticket: 'T-1', alreadyOpen: false })
    expect(await supportTicket.execute(ctx({ summary: 'Parcel late', priority: 'high' }))).toMatchObject({ port: 'ok', output: { ok: true, ticket: 'T-1' } })
    expect(lastCall().slice(1)).toEqual(['createSupportTicket', { summary: 'Parcel late', priority: 'high' }])
    ok({})
    await supportTicket.execute(ctx({ summary: 'x'.repeat(2000), priority: 'asap' }))
    expect(lastCall()[2]).toEqual({ summary: 'x'.repeat(1500) })
    h.callTool.mockClear()
    expect(await supportTicket.execute(ctx({ summary: ' ' }))).toMatchObject({ port: 'error', output: { error: 'no_summary' } })
    expect(h.callTool).not.toHaveBeenCalled()
  })

  it('a tool that is refused or fails takes the error exit with its code', async () => {
    refused('opted_out')
    expect(await supportTicket.execute(ctx({ summary: 's' }))).toEqual({ kind: 'next', port: 'error', output: { ok: false, error: 'opted_out' } })
    h.callTool.mockResolvedValueOnce({ status: 200, ok: false })
    expect(await storePaymentLink.execute(ctx({}))).toMatchObject({ port: 'error', output: { error: 'failed' } })
  })
})

describe('store.product_search', () => {
  it('is found with the products, the count and the var', async () => {
    ok({ products: [{ id: 'p1', name: 'Mug' }, { id: 'p2', name: 'Cup' }] })
    const r: any = await storeProductSearch.execute(ctx({ query: 'mug', limit: 3, name: 'found' }))
    expect(lastCall().slice(1)).toEqual(['searchProducts', { query: 'mug', limit: 3 }])
    expect(r.port).toBe('found')
    expect(r.vars).toEqual({ found: { products: [{ id: 'p1', name: 'Mug' }, { id: 'p2', name: 'Cup' }] } })
    expect(r.output).toEqual({ ok: true, products: [{ id: 'p1', name: 'Mug' }, { id: 'p2', name: 'Cup' }], count: 2 })
  })

  it('is none when nothing matches, error when the tool refuses', async () => {
    ok({ products: [] })
    expect(await storeProductSearch.execute(ctx({ query: 'unicorn' }))).toMatchObject({ port: 'none', output: { count: 0 } })
    ok({})
    expect(((await storeProductSearch.execute(ctx({ query: 'x' }))) as any).port).toBe('none')
    refused('failed')
    expect(await storeProductSearch.execute(ctx({ query: 'x' }))).toEqual({ kind: 'next', port: 'error', output: { ok: false, error: 'failed' } })
  })

  it('needs a query and keeps the limit between 1 and 8', async () => {
    expect(await storeProductSearch.execute(ctx({ query: ' ' }))).toMatchObject({ port: 'error', output: { error: 'no_query' } })
    ok({ products: [] })
    await storeProductSearch.execute(ctx({ query: 'a', limit: 50 }))
    expect(lastCall()[2].limit).toBe(8)
    ok({ products: [] })
    await storeProductSearch.execute(ctx({ query: 'a', limit: 0 }))
    expect(lastCall()[2].limit).toBe(1)
    ok({ products: [] })
    await storeProductSearch.execute(ctx({ query: 'a' }))
    expect(lastCall()[2].limit).toBe(5)
  })
})

describe('the wrappers in the manifest and the graph', () => {
  const WRAPPERS: Record<string, { tool: string; channel: boolean; ports: string[] }> = {
    'store.payment_link': { tool: 'sendPaymentLink', channel: true, ports: ['ok', 'error'] },
    'store.review_request': { tool: 'sendReviewLink', channel: true, ports: ['ok', 'error'] },
    'store.track_shipment': { tool: 'trackShipment', channel: false, ports: ['ok', 'error'] },
    'store.product_search': { tool: 'searchProducts', channel: false, ports: ['found', 'none', 'error'] },
    'store.product_link': { tool: 'sendProductLink', channel: true, ports: ['ok', 'error'] },
    'store.checkout_link': { tool: 'sendCheckoutLink', channel: true, ports: ['ok', 'error'] },
    'store.cod_confirm': { tool: 'confirmCodOrder', channel: false, ports: ['ok', 'error'] },
    'support.ticket': { tool: 'createSupportTicket', channel: false, ports: ['ok', 'error'] },
  }

  it.each(Object.entries(WRAPPERS))('%s: ports, channel flag and the tool the run may call', (type, w) => {
    expect(nodePorts({ type, config: {} })).toEqual(w.ports)
    expect(!!NODE_MANIFEST[type].channel, `${type} channel`).toBe(w.channel)
    expect(graphTools({ nodes: [{ id: 'n', type, config: {}, position: { x: 0, y: 0 } }], edges: [] })).toEqual([w.tool])
  })

  it('ai.answer may read the store info and search products, and nothing more', () => {
    expect(graphTools({ nodes: [{ id: 'n', type: 'ai.answer', config: {}, position: { x: 0, y: 0 } }], edges: [] }).sort()).toEqual(['getStoreInfo', 'searchProducts'])
  })

  it('validation points out a bad var name, limit or answer', () => {
    const g = (type: string, config: Record<string, unknown>) => ({
      nodes: [
        { id: 't', type: 'trigger.manual', config: {}, position: { x: 0, y: 0 } },
        { id: 'n', type, config, position: { x: 0, y: 0 } },
      ],
      edges: [{ id: '1', from: 't', fromPort: 'out', to: 'n' }],
    })
    const msgs = (type: string, config: Record<string, unknown>) => validateGraph(g(type, config)).errors.filter(e => e.nodeId === 'n').map(e => e.message)
    expect(msgs('store.product_search', { query: 'mug', limit: 5, name: 'found' })).toEqual([])
    expect(msgs('store.product_search', { query: 'mug', name: 'bad name' })).toEqual(['Use letters, numbers and underscores'])
    expect(msgs('store.product_search', { query: 'mug', limit: 20 })).toEqual(['Products is 1 to 8'])
    expect(msgs('store.product_search', { query: '' })).toEqual([])
    expect(msgs('store.product_link', {})).toEqual(['Product id or slug is required'])
    expect(msgs('support.ticket', { summary: ' ' })).toEqual([])
    expect(msgs('store.cod_confirm', { confirmed: 'maybe' })).toEqual(['The customer has an unknown value'])
    expect(msgs('store.cod_confirm', { confirmed: 'no', note: 'x' })).toEqual([])
    expect(msgs('store.cod_confirm', { confirmed: '{{vars.answer}}' })).toEqual([])
    expect(msgs('store.track_shipment', { name: '1x' })).toEqual(['Use letters, numbers and underscores'])
    expect(msgs('store.payment_link', {})).toEqual([])
  })

  it('validation flags a node that would send a marketing template on WhatsApp', () => {
    const msgs = (type: string, config: Record<string, unknown>) =>
      validateGraph({
        nodes: [{ id: 't', type: 'trigger.manual', config: {}, position: { x: 0, y: 0 } }, { id: 'n', type, config, position: { x: 0, y: 0 } }],
        edges: [{ id: '1', from: 't', fromPort: 'out', to: 'n' }],
      }).errors.filter(e => e.nodeId === 'n').map(e => e.message)
    const only = 'Workflows send utility templates only'
    expect(msgs('whatsapp.template', { template: 'lead/intro' })).toContain(only)
    expect(msgs('whatsapp.template', { template: 'lead/welcome' })).not.toContain(only)
    expect(msgs('message.send', { order: 'whatsapp,sms', text: 'x', waTemplate: 'cart/abandoned' })).toContain(only)
    expect(msgs('message.send', { order: 'sms', text: 'x', waTemplate: 'cart/abandoned' })).not.toContain(only)
    expect(msgs('store.checkout_link', { via: 'whatsapp' })).toContain(`${only}: send the cart link by SMS`)
    expect(msgs('store.checkout_link', { via: 'sms' })).toEqual([])
  })
})
