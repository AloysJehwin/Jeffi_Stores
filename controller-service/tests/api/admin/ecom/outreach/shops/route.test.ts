import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ find: vi.fn(), list: vi.fn(), status: vi.fn(), seen: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: vi.fn() }))
vi.mock('@controller/lib/outreach/shops/store', async orig => ({ ...(await orig<object>()), findShops: m.find, listShops: m.list, setShopStatus: m.status, noteSeen: m.seen }))

import { GET, PATCH, POST } from '@controller/app/api/(admin)/admin/ecom/outreach/shops/route'
import { ShopMapError } from '@controller/lib/outreach/shops/open-map'
import { ShopSearchError } from '@controller/lib/outreach/shops/store'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const url = 'http://localhost/api/admin/ecom/outreach/shops'
const get = (query = '') => GET(new NextRequest(url + query))
const send = (method: 'POST' | 'PATCH', body: unknown) =>
  (method === 'POST' ? POST : PATCH)(new NextRequest(url, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }))
const search = { region: 'IN-TN', trades: ['clothes', 'books'] }
const ID = '11111111-2222-4333-8444-555555555555'

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.find.mockResolvedValue({ found: 3, added: 2 })
  m.list.mockResolvedValue({ rows: [], total: 0, page: 1, pageSize: 25 })
  m.status.mockResolvedValue(1)
  m.seen.mockResolvedValue(true)
})

describe('/api/admin/ecom/outreach/shops', () => {
  it('reads with outreach read; searching and dropping need outreach write', async () => {
    await get()
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:read')
    await send('POST', search)
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:write')
    await send('PATCH', { ids: [ID], status: 'dropped' })
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:write')
  })

  it('does nothing for anyone else', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'Forbidden' }, { status: 403 }))
    expect([(await get()).status, (await send('POST', search)).status, (await send('PATCH', { ids: [ID], status: 'dropped' })).status]).toEqual([403, 403, 403])
    vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'viewer', scopes: [] } as any)
    vi.mocked(isPlatformAdmin).mockReturnValue(false)
    expect([(await get()).status, (await send('POST', search)).status, (await send('PATCH', { ids: [ID], status: 'dropped' })).status]).toEqual([403, 403, 403])
    for (const f of Object.values(m)) expect(f).not.toHaveBeenCalled()
  })

  it('passes the filters on, several values of one too, and drops empty ones', async () => {
    expect((await get('?country=IN&region=IN-TN%7CIN-KL&trade=books%7Cclothes&way=call&website=no&q=silk&page=2&dropped=')).status).toBe(200)
    expect(m.list).toHaveBeenCalledWith({ country: ['IN'], region: ['IN-TN', 'IN-KL'], trade: ['books', 'clothes'], way: ['call'], website: 'no', q: 'silk', page: 2, status: 'found' })
    await get('?dropped=true')
    expect(m.list).toHaveBeenLastCalledWith({ status: 'dropped' })
  })

  it.each(['?country=DE', '?country=IN%7CDE', '?region=IN-XX', '?trade=weapons', '?way=whatsapp', '?dropped=1', '?page=0', '?pageSize=501'])('refuses %s', async query => {
    expect((await get(query)).status).toBe(400)
    expect(m.list).not.toHaveBeenCalled()
  })

  it('searches one state, without shops that have a site unless told otherwise', async () => {
    const res = await send('POST', search)
    expect(await res.json()).toEqual({ found: 3, added: 2 })
    expect(m.find).toHaveBeenCalledWith({ region: expect.objectContaining({ code: 'IN-TN', name: 'Tamil Nadu' }), trades: ['clothes', 'books'], withoutWebsite: true, actor: 'admin:a1' })
    await send('POST', { ...search, withoutWebsite: false })
    expect(m.find).toHaveBeenLastCalledWith(expect.objectContaining({ withoutWebsite: false }))
  })

  it.each([
    ['no state', { trades: ['books'] }],
    ['a state of a country whose rules are not open', { ...search, region: 'DE-BE' }],
    ['no trade', { ...search, trades: [] }],
    ['an unknown trade', { ...search, trades: ['weapons'] }],
    ['no body', null],
  ])('does not search with %s', async (_what, body) => {
    expect((await send('POST', body)).status).toBe(400)
    expect(m.find).not.toHaveBeenCalled()
  })

  it('says why the map gave nothing', async () => {
    m.find.mockRejectedValueOnce(new ShopMapError('busy', 429)).mockRejectedValueOnce(new ShopSearchError('tooMany', 429)).mockRejectedValueOnce(new Error('db down'))
    const answers = [await send('POST', search), await send('POST', search), await send('POST', search)]
    expect(answers.map(r => r.status)).toEqual([429, 429, 500])
    expect(await Promise.all(answers.map(async r => (await r.json()).code))).toEqual(['busy', 'tooMany', undefined])
  })

  it('drops shops and puts them back', async () => {
    expect(await (await send('PATCH', { ids: [ID], status: 'dropped' })).json()).toEqual({ changed: 1 })
    expect(m.status).toHaveBeenCalledWith([ID], 'dropped', 'admin:a1')
    for (const body of [{ ids: [], status: 'dropped' }, { ids: ['1'], status: 'dropped' }, { ids: [ID], status: 'contacted' }]) expect((await send('PATCH', body)).status).toBe(400)
    expect(m.status).toHaveBeenCalledTimes(1)
  })

  it('keeps what a person saw on the shop’s own page', async () => {
    expect(await (await send('PATCH', { id: ID, seen: ' Contact page: orders here ' })).json()).toEqual({ changed: 1 })
    expect(m.seen).toHaveBeenCalledWith(ID, 'Contact page: orders here', 'admin:a1')
    m.seen.mockResolvedValue(false)
    expect(await (await send('PATCH', { id: ID, seen: 'Contact page: orders here' })).json()).toEqual({ changed: 0 })
    for (const body of [{ id: ID, seen: 'yes' }, { id: '1', seen: 'Contact page: orders here' }, { id: ID }]) expect((await send('PATCH', body)).status).toBe(400)
    expect(m.seen).toHaveBeenCalledTimes(2)
    expect(m.status).not.toHaveBeenCalled()
  })
})
