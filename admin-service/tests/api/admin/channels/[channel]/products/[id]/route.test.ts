import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ requireAdminScope: vi.fn(), one: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: m.requireAdminScope }))
vi.mock('@/lib/auth/plan-gate', () => ({ currentTenantPlanGate: async () => ({ allowed: true }) }))
vi.mock('@/lib/channels/product-list', () => ({ channelProduct: m.one }))

import { GET } from '@admin/app/api/(admin)/admin/channels/[channel]/products/[id]/route'

const P1 = '11111111-1111-4111-8111-111111111111'
const get = (channel: string, id: string) =>
  GET(new NextRequest(`https://acme.jeffistores.in/api/admin/channels/${channel}/products/${id}`), { params: Promise.resolve({ channel, id }) })

beforeEach(() => {
  vi.clearAllMocks()
  m.requireAdminScope.mockResolvedValue({ adminId: 'a1', email: 'x@acme.test', role: 'staff', scopes: [] })
  m.one.mockResolvedValue({ product: { id: P1 }, units: [{ option: 'S', listed: true }] })
})

describe('one product of a sales channel', () => {
  it('comes with its options, for who may read the channel and the products', async () => {
    expect(await (await get('gmc', P1)).json()).toEqual({ product: { id: P1 }, units: [{ option: 'S', listed: true }] })
    expect(m.requireAdminScope).toHaveBeenCalledWith(expect.anything(), ['merchant_sync:read', 'products:read'])
    m.requireAdminScope.mockResolvedValue(NextResponse.json({ error: 'nope' }, { status: 403 }))
    expect((await get('gmc', P1)).status).toBe(403)
  })

  it('answers 404 for a channel, an id or a product there is not', async () => {
    expect((await get('nowhere', P1)).status).toBe(404)
    expect((await get('gmc', 'x')).status).toBe(404)
    expect(m.one).not.toHaveBeenCalled()
    m.one.mockResolvedValue(null)
    expect((await get('gmc', P1)).status).toBe(404)
  })
})
