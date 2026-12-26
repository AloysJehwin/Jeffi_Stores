// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/controller-auth/gate', () => ({ requireController: vi.fn() }))
vi.mock('@controller/lib/platform-coupons/admin', () => ({
  listCoupons: vi.fn(async () => ({ coupons: [{ id: 'c1' }], totals: { running: 1 } })),
  createCoupon: vi.fn(async () => ({ ok: true, coupon: { id: 'c1', code: 'START50' } })),
  getCoupon: vi.fn(async () => ({ id: 'c1', code: 'START50' })),
  couponTakers: vi.fn(async () => []),
  updateCoupon: vi.fn(async () => ({ ok: true, coupon: { id: 'c1' }, was: { id: 'c1' } })),
  setCouponStatus: vi.fn(async () => ({ ok: true, coupon: { id: 'c1', status: 'paused' } })),
  deleteCoupon: vi.fn(async () => ({ ok: true, coupon: { id: 'c1' } })),
}))

import { GET, POST } from '@controller/app/api/(controller)/controller/marketing/coupons/route'
import { DELETE, GET as one, PATCH } from '@controller/app/api/(controller)/controller/marketing/coupons/[id]/route'
import { requireController } from '@/lib/controller-auth/gate'
import * as admin from '@controller/lib/platform-coupons/admin'

const ID = '11111111-1111-4111-8111-111111111111'
const req = (method: string, path = '', body?: unknown) =>
  new NextRequest(`http://localhost/api/controller/marketing/coupons${path}`, { method, ...(body !== undefined ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) })
const at = (id: string) => ({ params: Promise.resolve({ id }) })

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireController).mockResolvedValue({ userId: 'u1', email: 'staff@jeffi.in' } as any)
})

describe('marketing/coupons', () => {
  it('reads under marketing:read; every change needs marketing:write and stops without it', async () => {
    expect((await (await GET(req('GET', '?state=paused&search=di'))).json()).coupons).toHaveLength(1)
    expect(admin.listCoupons).toHaveBeenCalledWith({ state: 'paused', search: 'di' })
    expect(requireController).toHaveBeenLastCalledWith(expect.anything(), 'marketing:read')
    expect(await (await one(req('GET', `/${ID}`), at(ID))).json()).toEqual({ coupon: { id: 'c1', code: 'START50' }, takers: [] })
    expect(requireController).toHaveBeenLastCalledWith(expect.anything(), 'marketing:read')

    vi.mocked(requireController).mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 403 }))
    for (const r of [POST(req('POST', '', {})), PATCH(req('PATCH', `/${ID}`, { status: 'paused' }), at(ID)), DELETE(req('DELETE', `/${ID}`), at(ID))]) {
      expect((await r).status).toBe(403)
      expect(requireController).toHaveBeenLastCalledWith(expect.anything(), 'marketing:write')
    }
    for (const f of [admin.createCoupon, admin.setCouponStatus, admin.updateCoupon, admin.deleteCoupon]) expect(f).not.toHaveBeenCalled()
  })

  it('makes a coupon for the staff member, or says what is wrong', async () => {
    const made = await POST(req('POST', '', { code: 'START50' }))
    expect([made.status, await made.json()]).toEqual([201, { coupon: { id: 'c1', code: 'START50' } }])
    expect(admin.createCoupon).toHaveBeenCalledWith({ code: 'START50' }, expect.objectContaining({ userId: 'u1', email: 'staff@jeffi.in' }))
    vi.mocked(admin.createCoupon).mockResolvedValueOnce({ ok: false, status: 409, problem: 'codeTaken', error: 'Another coupon has this code', field: 'code' })
    const taken = await POST(req('POST', '', { code: 'START50' }))
    expect([taken.status, await taken.json()]).toEqual([409, { problem: 'codeTaken', error: 'Another coupon has this code', field: 'code' }])
  })

  it('changes the fields, or the status on its own', async () => {
    const r = await PATCH(req('PATCH', `/${ID}`, { maxClaims: 60 }), at(ID))
    expect([r.status, await r.json()]).toEqual([200, { coupon: { id: 'c1' } }])
    expect(admin.updateCoupon).toHaveBeenCalledWith(ID, { maxClaims: 60 }, expect.objectContaining({ email: 'staff@jeffi.in' }))
    expect((await PATCH(req('PATCH', `/${ID}`, { status: 'paused' }), at(ID))).status).toBe(200)
    expect(admin.setCouponStatus).toHaveBeenCalledWith(ID, 'paused', expect.anything())
    for (const body of [{ status: 'open' }, { status: 'paused', name: 'x' }, [], 'x']) expect((await PATCH(req('PATCH', `/${ID}`, body), at(ID))).status, JSON.stringify(body)).toBe(400)
    expect(admin.setCouponStatus).toHaveBeenCalledTimes(1)
  })

  it('answers 404 for an id that is none or unknown, 409 when an owner took what is to be deleted, 500 on a fault', async () => {
    for (const r of [one(req('GET', '/x'), at('x')), PATCH(req('PATCH', '/x', { name: 'x' }), at('x')), DELETE(req('DELETE', '/x'), at('x'))]) expect((await r).status).toBe(404)
    vi.mocked(admin.getCoupon).mockResolvedValueOnce(null)
    expect((await one(req('GET', `/${ID}`), at(ID))).status).toBe(404)
    expect(await (await DELETE(req('DELETE', `/${ID}`), at(ID))).json()).toEqual({ ok: true })
    vi.mocked(admin.deleteCoupon).mockResolvedValueOnce({ ok: false, status: 409, problem: 'taken', error: 'End it instead', taken: 2 })
    const r = await DELETE(req('DELETE', `/${ID}`), at(ID))
    expect([r.status, await r.json()]).toEqual([409, { problem: 'taken', error: 'End it instead', taken: 2 }])
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(admin.listCoupons).mockRejectedValueOnce(new Error('db'))
    expect((await GET(req('GET'))).status).toBe(500)
    quiet.mockRestore()
  })
})
