import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const auth = vi.hoisted(() => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => auth)
const pool = vi.hoisted(() => ({ query: vi.fn() }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => pool }))
const fx = vi.hoisted(() => ({ loadUsdInr: vi.fn() }))
vi.mock('@/lib/billing/fx', () => fx)
vi.mock('@jeffi/pricing', () => ({ usdInr: () => 91 }))
const manual = vi.hoisted(() => ({ addManualBill: vi.fn(), deleteManualBill: vi.fn(), listManualBills: vi.fn() }))
vi.mock('@controller/lib/costs/manual', async importOriginal => ({ ...(await importOriginal<typeof import('@controller/lib/costs/manual')>()), ...manual }))
const sources = vi.hoisted(() => ({ billSources: vi.fn() }))
vi.mock('@controller/lib/costs/sources', () => sources)

import { DELETE, GET, POST } from '@controller/app/api/(admin)/admin/ecom/billing/costs/route'

const URL_ = 'http://localhost/api/admin/ecom/billing/costs'
const ID = '0b8c7d1e-2f3a-4b5c-8d9e-0a1b2c3d4e5f'
const T1 = '11111111-1111-4111-8111-111111111111'
const get = (qs = '') => GET(new NextRequest(`${URL_}${qs}`))
const post = (body: unknown) => POST(new NextRequest(URL_, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }))
const del = (qs = '') => DELETE(new NextRequest(`${URL_}${qs}`, { method: 'DELETE' }))
const bill = { provider: 'google', service: 'Gemini', category: 'ai', from: '2026-11-01', to: '2026-11-30', amount: 100, currency: 'USD' }
const admin = { adminId: 'a-1', role: 'administrator', email: 'ops@jeffi.test', scopes: [] }

beforeEach(() => {
  vi.clearAllMocks()
  auth.requireAdminScope.mockResolvedValue(admin)
  sources.billSources.mockResolvedValue([{ source: 'aws', configured: true }])
  manual.listManualBills.mockResolvedValue([{ id: ID }])
  manual.addManualBill.mockResolvedValue({ id: ID })
  manual.deleteManualBill.mockResolvedValue(true)
  fx.loadUsdInr.mockResolvedValue({ rate: 90 })
})

describe('/api/admin/ecom/billing/costs auth', () => {
  it('asks for the read scope on GET and the write scope on POST and DELETE', async () => {
    await get()
    await post(bill)
    await del(`?id=${ID}`)
    expect(auth.requireAdminScope.mock.calls.map(c => c[1])).toEqual(['ecom_billing:read', 'ecom_billing:write', 'ecom_billing:write'])
  })

  it('passes the scope gate response through', async () => {
    auth.requireAdminScope.mockResolvedValue(NextResponse.json({ error: 'Forbidden' }, { status: 403 }))
    expect((await get()).status).toBe(403)
    expect((await post(bill)).status).toBe(403)
    expect((await del(`?id=${ID}`)).status).toBe(403)
    expect(manual.listManualBills).not.toHaveBeenCalled()
    expect(manual.addManualBill).not.toHaveBeenCalled()
    expect(manual.deleteManualBill).not.toHaveBeenCalled()
  })

  it('403s an admin who is not the platform administrator', async () => {
    auth.requireAdminScope.mockResolvedValue({ adminId: 'a-2', role: 'super_admin', scopes: ['ecom_billing:write'] })
    for (const res of [await get(), await post(bill), await del(`?id=${ID}`)]) {
      expect(res.status).toBe(403)
      expect(await res.json()).toEqual({ error: 'Insufficient permissions' })
    }
    expect(sources.billSources).not.toHaveBeenCalled()
    expect(manual.addManualBill).not.toHaveBeenCalled()
    expect(manual.deleteManualBill).not.toHaveBeenCalled()
  })
})

describe('GET /api/admin/ecom/billing/costs', () => {
  it('returns the sources and the hand-entered bills', async () => {
    const res = await get()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ sources: [{ source: 'aws', configured: true }], bills: [{ id: ID }] })
    expect(sources.billSources).toHaveBeenCalledWith(pool)
    expect(manual.listManualBills).toHaveBeenCalledWith(pool, undefined)
  })

  it('filters the bills to a valid period', async () => {
    await get('?from=2026-11-01&to=2026-11-30')
    expect(manual.listManualBills).toHaveBeenCalledWith(pool, { from: '2026-11-01', to: '2026-11-30' })
  })

  it.each([['?from=2026-11-01'], ['?to=2026-11-30'], ['?from=2026-11-30&to=2026-11-01'], ['?from=nope&to=2026-11-30'], ['?from=2026-02-31&to=2026-03-05']])('lists every bill for the period %s', async qs => {
    await get(qs)
    expect(manual.listManualBills).toHaveBeenCalledWith(pool, undefined)
  })
})

describe('POST /api/admin/ecom/billing/costs', () => {
  it('records a bill at the live rate and answers 201', async () => {
    const res = await post({ ...bill, provider: 'Google', tenantId: T1 })
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ id: ID })
    expect(manual.addManualBill).toHaveBeenCalledTimes(1)
    const [p, input, actor, rate] = manual.addManualBill.mock.calls[0]
    expect(p).toBe(pool)
    expect(input).toMatchObject({ provider: 'google', service: 'Gemini', category: 'ai', tenantId: T1, from: '2026-11-01', to: '2026-11-30', amount: 100, currency: 'USD' })
    expect(actor).toBe('ops@jeffi.test')
    expect(rate).toBe(90)
  })

  it('falls back to the pricing rate when the live one cannot be loaded, and records no actor without an email', async () => {
    fx.loadUsdInr.mockRejectedValue(new Error('offline'))
    auth.requireAdminScope.mockResolvedValue({ adminId: 'a-1', role: 'administrator', scopes: [] })
    expect((await post(bill)).status).toBe(201)
    const [, , actor, rate] = manual.addManualBill.mock.calls[0]
    expect(actor).toBeNull()
    expect(rate).toBe(91)
  })

  it('400s with the first validation message', async () => {
    const res = await post({ ...bill, to: '2026-10-31' })
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'The period ends before it starts' })
    expect(manual.addManualBill).not.toHaveBeenCalled()
  })

  it.each([[{ ...bill, currency: 'EUR' }], [{ ...bill, category: 'nope' }], [{ ...bill, amount: 'ten' }], [{ ...bill, provider: '' }], [{ ...bill, tenantId: 'acme' }], [{}], [null], ['not json']])('400s an invalid bill %#', async body => {
    const res = await post(body)
    expect(res.status).toBe(400)
    expect(typeof (await res.json()).error).toBe('string')
    expect(manual.addManualBill).not.toHaveBeenCalled()
  })

  it('400s when the store no longer exists', async () => {
    manual.addManualBill.mockRejectedValue(Object.assign(new Error('fk'), { code: '23503' }))
    const res = await post({ ...bill, tenantId: T1 })
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'That store no longer exists' })
  })

  it('rethrows any other database error', async () => {
    manual.addManualBill.mockRejectedValue(new Error('db down'))
    await expect(post(bill)).rejects.toThrow('db down')
  })
})

describe('DELETE /api/admin/ecom/billing/costs', () => {
  it.each([[''], ['?id='], ['?id=abc'], [`?id=${'g'.repeat(36)}`], [`?id=${ID}0`]])('400s a missing or malformed id %s', async qs => {
    const res = await del(qs)
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'id is required' })
    expect(manual.deleteManualBill).not.toHaveBeenCalled()
  })

  it('deletes a bill', async () => {
    const res = await del(`?id=${ID}`)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
    expect(manual.deleteManualBill).toHaveBeenCalledWith(pool, ID)
  })

  it('404s when there is no such hand-entered bill', async () => {
    manual.deleteManualBill.mockResolvedValue(false)
    const res = await del(`?id=${ID}`)
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'No such bill' })
  })
})
