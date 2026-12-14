import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({
  requireAdminScope: vi.fn(),
  getBusinessValues: vi.fn(),
  loadChannelContext: vi.fn(),
  previewProduct: vi.fn(),
}))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: m.requireAdminScope }))
vi.mock('@/lib/catalog/site-controls', () => ({ getBusinessValues: m.getBusinessValues }))
vi.mock('@/lib/channel-standard/load', () => ({ loadChannelContext: m.loadChannelContext }))
vi.mock('@/lib/channel-standard/report', () => ({ previewProduct: m.previewProduct }))

import { GET } from '@admin/app/api/(admin)/admin/products/[id]/channel-check/route'

const ID = '11111111-1111-4111-8111-111111111111'
const check = (id: string, qs = '') => GET(new NextRequest(`https://acme.jeffistores.in/api/admin/products/${id}/channel-check${qs}`), { params: Promise.resolve({ id }) })

beforeEach(() => {
  vi.clearAllMocks()
  m.requireAdminScope.mockResolvedValue({ adminId: 'a1', email: 'owner@crm.test', role: 'staff', scopes: ['products:read'] })
  m.loadChannelContext.mockImplementation(async (channel: string) => ({ channel }))
  m.previewProduct.mockImplementation(async (channel: string) => ({ productId: ID, mode: 'family', issues: [], channel }))
  m.getBusinessValues.mockResolvedValue({ sellerName: 'Acme Traders', sellerAddress: '1 Main Road, Pune' })
})

describe('product channel-check route', () => {
  it('needs products:read', async () => {
    m.requireAdminScope.mockResolvedValue(NextResponse.json({ error: 'nope' }, { status: 401 }))
    expect((await check(ID)).status).toBe(401)
    expect(m.requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'products:read')
    expect(m.previewProduct).not.toHaveBeenCalled()
  })

  it('checks the product on every channel with its context, and offers the business details', async () => {
    const res = await check(ID)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.channels.map((c: any) => c.channel)).toEqual(['amazon', 'flipkart', 'myntra', 'ajio'])
    expect(m.previewProduct).toHaveBeenCalledWith('myntra', ID, { channel: 'myntra' })
    expect(body.business).toEqual({ name: 'Acme Traders', address: '1 Main Road, Pune' })
  })

  it('narrows to one channel and rejects an unknown one', async () => {
    const body = await (await check(ID, '?channel=ajio')).json()
    expect(body.channels.map((c: any) => c.channel)).toEqual(['ajio'])
    expect((await check(ID, '?channel=gmc')).status).toBe(400)
  })

  it('answers 404 for a bad id or a missing product', async () => {
    expect((await check('nope')).status).toBe(404)
    m.previewProduct.mockResolvedValue(null)
    expect((await check(ID)).status).toBe(404)
  })

  it('offers no business fill when the store has no name or address, or it cannot be read', async () => {
    m.getBusinessValues.mockResolvedValue({ sellerName: '', sellerAddress: '' })
    expect((await (await check(ID)).json()).business).toBeNull()
    m.getBusinessValues.mockRejectedValue(new Error('down'))
    expect((await (await check(ID)).json()).business).toBeNull()
  })

  it('answers 500 when the check fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    m.previewProduct.mockRejectedValue(new Error('db down'))
    expect((await check(ID)).status).toBe(500)
  })
})
