import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ make: vi.fn(), list: vi.fn(), remove: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: vi.fn() }))
vi.mock('@controller/lib/store-preview/store', async orig => ({ ...(await orig<object>()), makePreview: m.make, listPreviews: m.list, deletePreviews: m.remove }))

import { DELETE, GET, POST } from '@controller/app/api/(admin)/admin/ecom/outreach/store-previews/route'
import { PreviewError } from '@controller/lib/store-preview/store'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const url = 'http://localhost/api/admin/ecom/outreach/store-previews'
const get = (query = '') => GET(new NextRequest(url + query))
const send = (method: 'POST' | 'DELETE', body: unknown) =>
  (method === 'POST' ? POST : DELETE)(new NextRequest(url, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }))
const ID = '11111111-2222-4333-8444-555555555555'
const TOKEN = 'abcdefghijklmnopqrstuv'
const shop = { name: 'Mala Silks', trade: 'clothes', country: 'IN', city: 'Madurai', language: 'ta', colours: 'maroon', products: 'Cotton saree, 899\nSilk scarf 450' }

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.make.mockResolvedValue({ id: ID, token: TOKEN, filling: true, expiresAt: '2027-01-28T00:00:00.000Z' })
  m.list.mockResolvedValue({ rows: [{ id: ID, token: TOKEN, name: 'Mala Silks' }], total: 1, page: 1, pageSize: 25 })
  m.remove.mockResolvedValue(1)
})

describe('/api/admin/ecom/outreach/store-previews', () => {
  it('reads with outreach read; making and deleting need outreach write', async () => {
    await get()
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:read')
    await send('POST', shop)
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:write')
    await send('DELETE', { ids: [ID] })
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:write')
  })

  it('does nothing for anyone else', async () => {
    const all = async () => [(await get()).status, (await send('POST', shop)).status, (await send('DELETE', { ids: [ID] })).status]
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'Forbidden' }, { status: 403 }))
    expect(await all()).toEqual([403, 403, 403])
    vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'viewer', scopes: [] } as any)
    vi.mocked(isPlatformAdmin).mockReturnValue(false)
    expect(await all()).toEqual([403, 403, 403])
    for (const f of Object.values(m)) expect(f).not.toHaveBeenCalled()
  })

  it('lists them with the address to pass on, by one or several values of a filter', async () => {
    const res = await get('?state=made%7Copened&trade=clothes&country=IN%7CDE&q=silk&page=2')
    expect((await res.json()).rows[0].url).toMatch(new RegExp(`^https?://[^/]+/store-preview/${TOKEN}$`))
    expect(m.list).toHaveBeenCalledWith({ state: ['made', 'opened'], trade: ['clothes'], country: ['IN', 'DE'], q: 'silk', page: 2 })
  })

  it.each(['?state=sent', '?state=made%7Csent', '?trade=weapons', '?country=BR', '?page=0', '?pageSize=201'])('refuses %s', async query => {
    expect((await get(query)).status).toBe(400)
    expect(m.list).not.toHaveBeenCalled()
  })

  it('reads the products as they were typed, and answers the address', async () => {
    const res = await send('POST', { ...shop, shop: ID })
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ id: ID, url: expect.stringMatching(new RegExp(`/store-preview/${TOKEN}$`)), filling: true, expiresAt: '2027-01-28T00:00:00.000Z' })
    expect(m.make).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Mala Silks', trade: 'clothes', country: 'IN', city: 'Madurai', language: 'ta', colours: 'maroon', source: 'shop_list', sourceRef: ID,
        products: [expect.objectContaining({ name: 'Cotton saree', price: 899 }), expect.objectContaining({ name: 'Silk scarf', price: 450 })],
      }),
      'admin:a1'
    )
  })

  it('makes one for a shop that is on no list', async () => {
    await send('POST', { name: 'Mala Silks', trade: 'clothes', country: 'IN' })
    expect(m.make).toHaveBeenCalledWith({ name: 'Mala Silks', trade: 'clothes', country: 'IN', products: [] }, 'admin:a1')
  })

  it.each([
    ['no trade', { ...shop, trade: undefined }],
    ['an unknown trade', { ...shop, trade: 'weapons' }],
    ['a shop that is no id', { ...shop, shop: '1' }],
    ['a novel of products', { ...shop, products: 'x'.repeat(6001) }],
    ['no body', null],
  ])('makes none with %s', async (_what, body) => {
    expect((await send('POST', body)).status).toBe(400)
    expect(m.make).not.toHaveBeenCalled()
  })

  it('says by its code why there is none', async () => {
    m.make.mockRejectedValueOnce(new PreviewError('removed')).mockRejectedValueOnce(new PreviewError('name')).mockRejectedValueOnce(new Error('db down'))
    const answers = [await send('POST', shop), await send('POST', shop), await send('POST', shop)]
    expect(answers.map(r => r.status)).toEqual([409, 400, 500])
    expect(await Promise.all(answers.map(async r => (await r.json()).code))).toEqual(['removed', 'name', undefined])
  })

  it('deletes by id only', async () => {
    expect(await (await send('DELETE', { ids: [ID] })).json()).toEqual({ deleted: 1 })
    expect(m.remove).toHaveBeenCalledWith([ID])
    for (const body of [{ ids: [] }, { ids: ['1'] }, null]) expect((await send('DELETE', body)).status).toBe(400)
    expect(m.remove).toHaveBeenCalledTimes(1)
  })
})
