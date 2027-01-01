import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({
  requireAdminScope: vi.fn(),
  planGate: vi.fn(),
  products: vi.fn(),
  onSale: vi.fn(),
  setListed: vi.fn(),
  setRule: vi.fn(),
  batch: vi.fn(),
  send: vi.fn(),
  held: vi.fn(),
  mode: vi.fn(),
  setStock: vi.fn(),
  sendStock: vi.fn(),
  later: [] as (() => Promise<unknown>)[],
}))
vi.mock('next/server', async importOriginal => ({ ...(await importOriginal<typeof import('next/server')>()), after: (job: () => Promise<unknown>) => void m.later.push(job) }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: m.requireAdminScope }))
vi.mock('@/lib/auth/plan-gate', () => ({ currentTenantPlanGate: m.planGate }))
vi.mock('@/lib/channels/product-list', () => ({
  channelProducts: m.products,
  onSaleThere: m.onSale,
  filterTarget: async (channel: string, q: Record<string, string>, moved?: object[]) => ({ query: { sql: `every ${channel}`, params: moved ? [q, ...moved] : [q] } }),
  targetIds: async (t: any) => t.productIds ?? Array.from({ length: 60 }, (_, i) => `p${i}`),
  brandHeldCount: m.held,
}))
vi.mock('@/lib/channels/product-choice', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/channels/product-choice')>()),
  setListed: m.setListed,
  setNewProductsRule: m.setRule,
  batchProducts: m.batch,
}))
vi.mock('@/lib/channels/product-send', () => ({ sendNow: m.send, sendStock: m.sendStock }))
vi.mock('@/lib/channels/channel-stock', () => ({ channelStockMode: m.mode, setChannelStock: m.setStock, MAX_CHANNEL_STOCK: 999_999 }))

import { GET, POST } from '@admin/app/api/(admin)/admin/channels/[channel]/products/route'
import { PRODUCT_CHANNELS, productChannel } from '@/lib/channels/product-channels'

const P1 = '11111111-1111-4111-8111-111111111111'
const P2 = '22222222-2222-4222-8222-222222222222'
const WRITER = { adminId: 'a1', email: 'owner@acme.test', role: 'staff', scopes: ['amazon:read', 'amazon:write', 'products:read', 'myntra:read'] }
const ACTOR = { adminId: 'a1', email: 'owner@acme.test' }
const ctx = (channel: string) => ({ params: Promise.resolve({ channel }) })
const url = (channel: string, query = '') => `https://acme.jeffistores.in/api/admin/channels/${channel}/products${query}`
const get = (channel: string, query = '') => GET(new NextRequest(url(channel, query)), ctx(channel))
const post = (channel: string, body: unknown) =>
  POST(new NextRequest(url(channel), { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers: { 'content-type': 'application/json' } }), ctx(channel))

beforeEach(() => {
  vi.clearAllMocks()
  m.later = []
  m.requireAdminScope.mockResolvedValue(WRITER)
  m.planGate.mockResolvedValue({ allowed: true, plan: 'pro', upgradeRequired: null })
  m.products.mockResolvedValue({ rows: [{ id: P1 }], total: 1 })
  m.onSale.mockResolvedValue({ products: 2, there: 1, theirs: 0 })
  m.setListed.mockResolvedValue({ ok: true, result: { chosen: 2, changed: 2, batch: '2026-12-26 10:00:00.123456+00' }, problems: [] })
  m.setRule.mockResolvedValue({ ok: true, problems: [] })
  m.batch.mockResolvedValue([P1])
  m.send.mockResolvedValue({ ok: true, problems: [], result: { sent: 1, off: 0, still: 0, theirs: 0, problems: [] } })
  m.held.mockResolvedValue(0)
  m.mode.mockResolvedValue('own')
  m.setStock.mockResolvedValue({ ok: true, result: { saved: 1, products: 1 }, problems: [] })
  m.sendStock.mockResolvedValue({ sent: 'now', problem: null })
})

describe('the products of a sales channel', () => {
  it('answers 404 for a channel the store chooses no products for', async () => {
    expect((await get('razorpay')).status).toBe(404)
    expect((await post('razorpay', { action: 'rule', rule: 'wait' })).status).toBe(404)
    expect(m.requireAdminScope).not.toHaveBeenCalled()
  })

  it("takes the channel's read scope, the products' and the channel's plan", async () => {
    expect((await get('amazon')).status).toBe(200)
    expect(m.requireAdminScope).toHaveBeenCalledWith(expect.anything(), ['amazon:read', 'products:read'])
    m.requireAdminScope.mockResolvedValue(NextResponse.json({ error: 'nope' }, { status: 403 }))
    expect((await get('amazon')).status).toBe(403)
    m.requireAdminScope.mockResolvedValue(WRITER)
    m.planGate.mockResolvedValue({ allowed: false, plan: 'growth', upgradeRequired: 'pro' })
    expect((await get('amazon')).status).toBe(403)
    expect(m.products).toHaveBeenCalledTimes(1)
  })

  it('filters, sorts and pages', async () => {
    expect(await (await get('amazon', '?search=drill&listed=true&state=live&nonsense=1&sort=price&dir=desc&page=3&pageSize=1000')).json()).toEqual({ rows: [{ id: P1 }], total: 1 })
    expect(m.products).toHaveBeenCalledWith('amazon', { search: 'drill', listed: 'true', state: 'live' }, { sort: 'price', dir: 'desc', page: 3, pageSize: 100 })
  })

  it.each(PRODUCT_CHANNELS)('changing takes the write scope of that very channel: %s', async channel => {
    const own = productChannel(channel).writeScope
    m.requireAdminScope.mockResolvedValue({ ...WRITER, scopes: PRODUCT_CHANNELS.map(c => productChannel(c).writeScope).filter(s => s !== own) })
    const res = await post(channel, { action: 'choose', listed: true, ids: [P1] })
    expect([res.status, (await res.json()).error]).toEqual([403, 'Insufficient permissions'])
    expect(m.setListed).not.toHaveBeenCalled()
    m.requireAdminScope.mockResolvedValue({ ...WRITER, scopes: [own] })
    expect((await post(channel, { action: 'choose', listed: true, ids: [P1] })).status).toBe(200)
  })

  it('puts products, options or everything the filters match on the channel', async () => {
    const res = await post('amazon', { action: 'choose', listed: true, ids: [P1, P2] })
    expect(await res.json()).toEqual({ ok: true, chosen: 2, changed: 2, batch: '2026-12-26 10:00:00.123456+00', held: 0 })
    expect(m.setListed).toHaveBeenLastCalledWith('amazon', { productIds: [P1, P2] }, true, ACTOR)
    await post('amazon', { action: 'choose', listed: false, units: [{ productId: P1, variantId: P2 }] })
    expect(m.setListed).toHaveBeenLastCalledWith('amazon', { units: [{ productId: P1, variantId: P2 }] }, false, ACTOR)
    await post('amazon', { action: 'choose', listed: true, filter: 'search=drill&stock=low&page=2' })
    expect(m.setListed).toHaveBeenLastCalledWith('amazon', { query: { sql: 'every amazon', params: [{ search: 'drill', stock: 'low' }] } }, true, ACTOR)
  })

  it('takes along what the choice before moved out of the filter', async () => {
    const moved = [{ channel: 'flipkart', batch: '2026-12-26 10:00:00.123456+00' }]
    await post('amazon', { action: 'choose', listed: true, filter: 'on_flipkart=false', moved })
    expect(m.setListed).toHaveBeenLastCalledWith('amazon', { query: { sql: 'every amazon', params: [{ on_flipkart: 'false' }, ...moved] } }, true, ACTOR)
    await post('amazon', { action: 'choose', listed: false, preview: true, filter: 'on_flipkart=false', moved })
    expect(m.onSale).toHaveBeenLastCalledWith('amazon', { query: { sql: 'every amazon', params: [{ on_flipkart: 'false' }, ...moved] } })
  })

  it('says how many of the products just put on wait for their brand there, counted on the choice itself', async () => {
    m.held.mockResolvedValue(3)
    // A filter that asks for what is not listed no longer matches them once they are: the batch names them.
    expect((await (await post('amazon', { action: 'choose', listed: true, filter: 'listed=false' })).json()).held).toBe(3)
    expect(m.batch).toHaveBeenCalledWith('amazon', '2026-12-26 10:00:00.123456+00')
    expect(m.held).toHaveBeenCalledWith('amazon', [P1])
    m.held.mockClear()
    expect((await (await post('amazon', { action: 'choose', listed: false, ids: [P1] })).json()).held).toBe(0)
    await post('amazon', { action: 'choose', listed: true, units: [{ productId: P1, variantId: P2 }] })
    m.setListed.mockResolvedValue({ ok: true, result: { chosen: 2, changed: 0, batch: '2026-12-26 10:00:00.123456+00' }, problems: [] })
    await post('amazon', { action: 'choose', listed: true, ids: [P1] })
    expect(m.held).not.toHaveBeenCalled()
  })

  it('names the products of a choice, of ids or of the filters, for a send in parts, and sends nothing', async () => {
    expect(await (await post('amazon', { action: 'ids', batch: '2026-12-26 10:00:00.123456+00' })).json()).toEqual({ ids: [P1], more: 0 })
    const all = await (await post('amazon', { action: 'ids', filter: '' })).json()
    expect([all.ids.length, all.more]).toEqual([60, 0])
    // More than one run takes: the first ones, and how many more there are.
    m.batch.mockResolvedValue(Array.from({ length: 5003 }, (_, i) => `q${i}`))
    const big = await (await post('amazon', { action: 'ids', batch: '2026-12-26 10:00:00.123456+00' })).json()
    expect([big.ids.length, big.ids[4999], big.more]).toEqual([5000, 'q4999', 3])
    expect((await post('amazon', { action: 'ids', units: [{ productId: P1, variantId: P2 }] })).status).toBe(400)
    expect((await post('amazon', { action: 'ids', ids: [P1], filter: '' })).status).toBe(400)
    expect(m.send).not.toHaveBeenCalled()
    expect(m.later).toEqual([])
  })

  it('a preview counts what is on sale there and changes nothing', async () => {
    expect(await (await post('amazon', { action: 'choose', listed: false, preview: true, ids: [P1, P2] })).json()).toEqual({ products: 2, there: 1, theirs: 0 })
    expect(m.onSale).toHaveBeenCalledWith('amazon', { productIds: [P1, P2] })
    expect(m.setListed).not.toHaveBeenCalled()
  })

  it('refuses a body that names nothing, or two things', async () => {
    const bad = [
      'not json',
      {},
      { action: 'choose', listed: true },
      { action: 'choose', listed: true, ids: [] },
      { action: 'choose', listed: true, ids: ['x'] },
      { action: 'choose', listed: true, ids: Array(5001).fill(P1) },
      { action: 'choose', listed: true, ids: [P1], filter: '' },
      { action: 'choose', ids: [P1] },
      { action: 'choose', listed: true, filter: '', moved: [{ channel: 'razorpay', batch: '2026-12-26 10:00:00.123456+00' }] },
      { action: 'choose', listed: true, filter: '', moved: [{ channel: 'amazon', batch: 'yesterday' }] },
      { action: 'choose', listed: false, preview: true, units: [{ productId: P1, variantId: P2 }] },
      { action: 'send' },
      { action: 'send', batch: "'; drop table products" },
      { action: 'rule', rule: 'never' },
    ]
    for (const body of bad) expect((await post('amazon', body)).status, JSON.stringify(body)).toBe(400)
    expect(m.setListed).not.toHaveBeenCalled()
    expect(m.send).not.toHaveBeenCalled()
  })

  it('sends a choice at once and says what came of it', async () => {
    m.send.mockResolvedValue({ ok: true, problems: [], result: { sent: 1, off: 0, still: 0, theirs: 0, problems: [{ sku: 'A', error: 'No photo' }] } })
    const body = await (await post('amazon', { action: 'send', batch: '2026-12-26 10:00:00.123456+00', remove: true })).json()
    expect(m.batch).toHaveBeenCalledWith('amazon', '2026-12-26 10:00:00.123456+00')
    expect(m.send).toHaveBeenCalledWith('amazon', [P1], expect.objectContaining({ remove: true }), ACTOR)
    expect(body).toEqual({ ok: true, products: 1, sent: 1, off: 0, still: 0, theirs: 0, failed: 1, problems: [{ sku: 'A', error: 'No photo' }] })
    m.send.mockResolvedValue({ ok: false, problems: ['Amazon is not connected'] })
    const refused = await post('amazon', { action: 'send', ids: [P1] })
    expect([refused.status, (await refused.json()).error]).toEqual([400, 'Amazon is not connected'])
  })

  it('goes on after the answer when it is many', async () => {
    expect(await (await post('amazon', { action: 'send', filter: '' })).json()).toEqual({ ok: true, started: true, products: 60 })
    expect(m.send).not.toHaveBeenCalled()
    await m.later[0]()
    expect(m.send).toHaveBeenCalledWith('amazon', expect.arrayContaining(['p59']), expect.anything(), ACTOR)
  })

  it("saves the channel's own stock number and takes it there", async () => {
    const units = [{ productId: P1, variantId: P2 }]
    expect(await (await post('amazon', { action: 'stock', quantity: 12, units })).json()).toEqual({ ok: true, saved: 1, products: 1, sent: 'now', problem: null })
    expect(m.setStock).toHaveBeenCalledWith('amazon', { units }, 12, ACTOR)
    expect(m.sendStock).toHaveBeenCalledWith('amazon', [P1])
    // Everything the filters match goes after the answer.
    m.sendStock.mockClear()
    expect(await (await post('amazon', { action: 'stock', quantity: 3, filter: '' })).json()).toMatchObject({ ok: true, sent: 'later' })
    expect(m.sendStock).not.toHaveBeenCalled()
    await m.later[0]()
    expect(m.sendStock).toHaveBeenCalledWith('amazon')
  })

  it('takes no number while stock validation is on, nor one that is none, nor for a feed without orders', async () => {
    for (const quantity of [-1, 1.5, 1_000_000, '5']) expect((await post('amazon', { action: 'stock', quantity, ids: [P1] })).status).toBe(400)
    m.requireAdminScope.mockResolvedValue({ ...WRITER, scopes: [...WRITER.scopes, productChannel('gmc').writeScope] })
    expect((await post('gmc', { action: 'stock', quantity: 5, ids: [P1] })).status).toBe(400)
    m.mode.mockResolvedValue('inventory')
    const res = await post('amazon', { action: 'stock', quantity: 5, ids: [P1] })
    expect([res.status, (await res.json()).error]).toEqual([409, 'Stock validation is on: the listed stock follows your inventory.'])
    m.requireAdminScope.mockResolvedValue({ ...WRITER, scopes: ['amazon:read', 'products:read'] })
    expect((await post('amazon', { action: 'stock', quantity: 5, ids: [P1] })).status).toBe(403)
    expect(m.setStock).not.toHaveBeenCalled()
  })

  it('sets the rule for new products', async () => {
    expect(await (await post('amazon', { action: 'rule', rule: 'wait' })).json()).toEqual({ ok: true, rule: 'wait' })
    expect(m.setRule).toHaveBeenCalledWith('amazon', 'wait', ACTOR)
  })
})
