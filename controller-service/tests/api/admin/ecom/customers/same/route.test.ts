import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const auth = vi.hoisted(() => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => auth)
const scopes = vi.hoisted(() => ({ hasScope: vi.fn(), isPlatformAdmin: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => scopes)
const gate = vi.hoisted(() => ({ controllerHostRefusal: vi.fn(), controllerSessionOf: vi.fn(), onControllerHost: vi.fn() }))
vi.mock('@/lib/controller-auth/gate', () => gate)
const same = vi.hoisted(() => ({ sameCustomers: vi.fn() }))
vi.mock('@controller/lib/customers/same', () => same)
const merge = vi.hoisted(() => ({ recentMerges: vi.fn() }))
vi.mock('@controller/lib/customers/merge', () => merge)

import { GET } from '@controller/app/api/(admin)/admin/ecom/customers/same/route'

const get = () => GET(new NextRequest('http://localhost/api/admin/ecom/customers/same'))

beforeEach(() => {
  vi.clearAllMocks()
  gate.controllerHostRefusal.mockResolvedValue(null)
  auth.authenticateAdmin.mockResolvedValue({ adminId: 'a-1', email: 'admin@example.test', role: 'admin', scopes: [] })
  scopes.hasScope.mockReturnValue(true)
  scopes.isPlatformAdmin.mockReturnValue(true)
  gate.onControllerHost.mockReturnValue(false)
  gate.controllerSessionOf.mockResolvedValue(null)
  same.sameCustomers.mockResolvedValue({ groups: [{ reasons: ['mail'], customers: [] }], total: 1 })
  merge.recentMerges.mockResolvedValue([{ id: 'm-1' }])
})

describe('GET /api/admin/ecom/customers/same', () => {
  it('lists the look-alike customers and the latest merges to a reader', async () => {
    const res = await get()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ groups: [{ reasons: ['mail'], customers: [] }], total: 1, merges: [{ id: 'm-1' }], mayMerge: true })
    expect(scopes.hasScope).toHaveBeenCalledWith('admin', [], 'ecom_customers:read')
  })

  it('says whether this admin may merge and undo: platform staff, on the controller host only with a role that writes customers', async () => {
    const may = async () => (await (await get()).json()).mayMerge
    scopes.isPlatformAdmin.mockReturnValueOnce(false)
    expect(await may()).toBe(false)
    gate.onControllerHost.mockReturnValue(true)
    expect(await may()).toBe(false)
    gate.controllerSessionOf.mockResolvedValueOnce({ userId: 'u-1', email: 'ops@example.test', role: 'viewer' })
    expect(await may()).toBe(false)
    gate.controllerSessionOf.mockResolvedValueOnce({ userId: 'u-1', email: 'ops@example.test', role: 'administrator' })
    expect(await may()).toBe(true)
  })

  it('401s, 403s and passes the controller host refusal on', async () => {
    auth.authenticateAdmin.mockResolvedValueOnce(null)
    expect((await get()).status).toBe(401)
    scopes.hasScope.mockReturnValueOnce(false)
    expect((await get()).status).toBe(403)
    gate.controllerHostRefusal.mockResolvedValueOnce(NextResponse.json({ error: 'step up' }, { status: 403 }))
    expect((await get()).status).toBe(403)
    expect(same.sameCustomers).toHaveBeenCalledTimes(0)
  })
})
