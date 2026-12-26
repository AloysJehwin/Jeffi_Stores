import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ requireAdminScope: vi.fn(), product: vi.fn(), reach: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: m.requireAdminScope }))
vi.mock('@/lib/channels/product-list', () => ({ channelProduct: m.product }))
vi.mock('@/lib/channels/product-send', () => ({ channelReach: m.reach }))

import { GET } from '@admin/app/api/(admin)/admin/channels/products/route'

const ID = '11111111-1111-4111-8111-111111111111'
const NONE = { connected: false, sends: false, takesOff: false }
const get = (query = '') => GET(new NextRequest(`https://acme.jeffistores.in/api/admin/channels/products${query}`))
const as = (scopes: string[]) => m.requireAdminScope.mockResolvedValue({ adminId: 'a1', email: 'x@acme.test', role: 'staff', scopes })

beforeEach(() => {
  vi.clearAllMocks()
  as(['products:read', 'amazon:read', 'merchant_sync:write', 'orders:read'])
  m.reach.mockResolvedValue(NONE)
  m.product.mockImplementation(async (channel: string, id: string) => ({ product: { id, listed: channel === 'amazon' ? 1 : 0 }, units: [] }))
})

describe('the sales channels a store chooses products for', () => {
  it('are those the caller may see, with what can be done there', async () => {
    m.reach.mockImplementation(async (c: string) => (c === 'gmc' ? { connected: true, sends: true, takesOff: true } : NONE))
    const res = await get()
    expect([res.status, await res.json()]).toEqual([
      200,
      { channels: [{ channel: 'amazon', ...NONE, product: null }, { channel: 'gmc', connected: true, sends: true, takesOff: true, product: null }] },
    ])
    expect(m.requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'products:read')
    expect(m.product).not.toHaveBeenCalled()
  })

  it('tell how one product stands on each', async () => {
    const { channels } = await (await get(`?product=${ID}`)).json()
    expect(channels.map((c: any) => [c.channel, c.product])).toEqual([['amazon', { id: ID, listed: 1 }], ['gmc', { id: ID, listed: 0 }]])
    // A draft, or a digital product.
    m.product.mockResolvedValue(null)
    expect((await (await get(`?product=${ID}`)).json()).channels.map((c: any) => c.product)).toEqual([null, null])
    expect((await get('?product=drill')).status).toBe(404)
  })

  it('are none for who sees products only, and refused without that', async () => {
    as(['products:read'])
    expect(await (await get()).json()).toEqual({ channels: [] })
    m.requireAdminScope.mockResolvedValue(NextResponse.json({ error: 'nope' }, { status: 403 }))
    expect((await get()).status).toBe(403)
  })
})
