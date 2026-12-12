import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const auth = vi.hoisted(() => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => auth)
const reg = vi.hoisted(() => ({ getTenant: vi.fn(), setOwnDelhivery: vi.fn(), setOwnShiprocket: vi.fn() }))
vi.mock('@/lib/tenant-registry', () => reg)
const res_ = vi.hoisted(() => ({ hasOwnDelhiveryToken: vi.fn(), hasOwnShiprocketAuth: vi.fn() }))
vi.mock('@/lib/integrations/resolve', () => res_)

import { PATCH } from '@controller/app/api/(admin)/admin/ecom/[tenantId]/delivery-mode/route'

const call = (body: unknown) =>
  PATCH(new NextRequest('http://localhost/api/admin/ecom/t-1/delivery-mode', { method: 'PATCH', body: typeof body === 'string' ? body : JSON.stringify(body) }), {
    params: Promise.resolve({ tenantId: 't-1' }),
  })

beforeEach(() => {
  vi.clearAllMocks()
  auth.authenticateAdmin.mockResolvedValue({ adminId: 'a-1', role: 'administrator', scopes: [] })
  reg.getTenant.mockResolvedValue({ id: 't-1' })
  res_.hasOwnDelhiveryToken.mockResolvedValue(true)
  res_.hasOwnShiprocketAuth.mockResolvedValue(true)
})

describe('PATCH /api/admin/ecom/[tenantId]/delivery-mode', () => {
  it('401s when unauthenticated', async () => {
    auth.authenticateAdmin.mockResolvedValue(null)
    expect((await call({ own_delhivery: true })).status).toBe(401)
  })

  it('403s for a non-administrator', async () => {
    auth.authenticateAdmin.mockResolvedValue({ adminId: 'a-2', role: 'super_admin', scopes: [] })
    expect((await call({ own_delhivery: true })).status).toBe(403)
    expect(reg.setOwnDelhivery).not.toHaveBeenCalled()
  })

  it('404s for an unknown tenant', async () => {
    reg.getTenant.mockResolvedValue(null)
    expect((await call({ own_delhivery: true })).status).toBe(404)
  })

  it('400s for a bad body', async () => {
    expect((await call({ own_delhivery: 1 })).status).toBe(400)
  })

  it('refuses own-Delhivery without a connected token', async () => {
    res_.hasOwnDelhiveryToken.mockResolvedValue(false)
    expect((await call({ own_delhivery: true })).status).toBe(409)
    expect(reg.setOwnDelhivery).not.toHaveBeenCalled()
  })

  it('enables and disables own-Delhivery', async () => {
    expect(await (await call({ own_delhivery: true })).json()).toEqual({ success: true, own_delhivery: true })
    expect(reg.setOwnDelhivery).toHaveBeenLastCalledWith('t-1', true)
    await call({ own_delhivery: false })
    expect(reg.setOwnDelhivery).toHaveBeenLastCalledWith('t-1', false)
  })

  it('refuses own-Shiprocket without a saved login', async () => {
    res_.hasOwnShiprocketAuth.mockResolvedValue(false)
    expect((await call({ own_shiprocket: true })).status).toBe(409)
    expect(reg.setOwnShiprocket).not.toHaveBeenCalled()
  })

  it('refuses own-Shiprocket on the flagship', async () => {
    const { FLAGSHIP_TENANT_ID } = await import('@/lib/tenancy/tenant-context')
    const r = await PATCH(new NextRequest('http://localhost/x', { method: 'PATCH', body: JSON.stringify({ own_shiprocket: true }) }), { params: Promise.resolve({ tenantId: FLAGSHIP_TENANT_ID }) })
    expect(r.status).toBe(409)
    expect(reg.setOwnShiprocket).not.toHaveBeenCalled()
  })

  it('enables and disables own-Shiprocket without touching Delhivery', async () => {
    expect(await (await call({ own_shiprocket: true })).json()).toEqual({ success: true, own_shiprocket: true })
    expect(reg.setOwnShiprocket).toHaveBeenLastCalledWith('t-1', true)
    await call({ own_shiprocket: false })
    expect(reg.setOwnShiprocket).toHaveBeenLastCalledWith('t-1', false)
    expect(reg.setOwnDelhivery).not.toHaveBeenCalled()
  })
})
