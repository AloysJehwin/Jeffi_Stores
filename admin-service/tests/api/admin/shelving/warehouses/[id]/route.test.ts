import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn() }))
vi.mock('@/lib/warehouses/warehouses', () => ({
  getWarehouse: vi.fn(),
  updateWarehouse: vi.fn(),
  setWarehouseActive: vi.fn(),
  removeWarehouse: vi.fn(),
}))
vi.mock('@/lib/warehouses/routing', () => ({ recomputeOpenOrders: vi.fn().mockResolvedValue(0) }))

import { PATCH, DELETE } from '@admin/app/api/(admin)/admin/shelving/warehouses/[id]/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { getWarehouse, updateWarehouse, setWarehouseActive, removeWarehouse } from '@/lib/warehouses/warehouses'
import { recomputeOpenOrders } from '@/lib/warehouses/routing'

const ADMIN = { adminId: 'admin-1', role: 'super_admin', scopes: ['inventory'] }
const WH_ID = 'wh-uuid-1'
const PARAMS = { params: Promise.resolve({ id: WH_ID }) }
const WAREHOUSE = { id: WH_ID, name: 'Main Warehouse', code: 'MAIN', is_active: true }

const makePatch = (body: object) =>
  new NextRequest(`http://localhost/api/admin/shelving/warehouses/${WH_ID}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
const makeDelete = () => new NextRequest(`http://localhost/api/admin/shelving/warehouses/${WH_ID}`, { method: 'DELETE' })

const mockAuth = vi.mocked(authenticateAdmin)
const mockHasScope = vi.mocked(hasScope)
const mockUpdate = vi.mocked(updateWarehouse)
const mockActive = vi.mocked(setWarehouseActive)
const mockRemove = vi.mocked(removeWarehouse)

describe('PATCH /api/admin/shelving/warehouses/[id]', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mockAuth.mockResolvedValue(ADMIN as any)
    mockHasScope.mockReturnValue(true)
    mockUpdate.mockResolvedValue({ ok: true, warehouse: WAREHOUSE } as any)
    mockActive.mockResolvedValue({ ok: true, warehouse: WAREHOUSE } as any)
    vi.mocked(getWarehouse).mockResolvedValue(WAREHOUSE as any)
    vi.mocked(recomputeOpenOrders).mockResolvedValue(0)
  })

  it('returns 401 when not authenticated', async () => {
    mockAuth.mockResolvedValue(null)
    expect((await PATCH(makePatch({ name: 'Test' }), PARAMS)).status).toBe(401)
  })

  it('returns 403 without shelving:write', async () => {
    mockHasScope.mockReturnValue(false)
    expect((await PATCH(makePatch({ name: 'Test' }), PARAMS)).status).toBe(403)
    expect(mockHasScope).toHaveBeenCalledWith(ADMIN.role, ADMIN.scopes, 'shelving:write')
  })

  it('updates through the warehouses lib with trimmed values and returns the fresh row', async () => {
    const res = await PATCH(makePatch({ name: '  Warehouse A  ', code: '  WHA  ', address: '   ' }), PARAMS)
    expect(res.status).toBe(200)
    expect((await res.json()).warehouse.id).toBe(WH_ID)
    expect(mockUpdate).toHaveBeenCalledWith(WH_ID, { name: 'Warehouse A', code: 'WHA', address: '' })
    expect(mockActive).not.toHaveBeenCalled()
  })

  it('deactivates through setWarehouseActive so the open shelf follows', async () => {
    await PATCH(makePatch({ is_active: false }), PARAMS)
    expect(mockUpdate).not.toHaveBeenCalled()
    expect(mockActive).toHaveBeenCalledWith(WH_ID, false)
  })

  it('refuses a code change once shelf labels use it', async () => {
    mockUpdate.mockResolvedValue({ ok: false, error: 'The code is locked: shelf labels already use it', status: 409 })
    const res = await PATCH(makePatch({ code: 'NEW', is_active: true }), PARAMS)
    expect(res.status).toBe(409)
    expect((await res.json()).error).toMatch(/locked/)
    expect(mockActive).not.toHaveBeenCalled()
  })

  it('returns 404 when the warehouse is gone, 400 when nothing to change', async () => {
    mockUpdate.mockResolvedValue({ ok: false, error: 'Warehouse not found', status: 404 })
    expect((await PATCH(makePatch({ name: 'X' }), PARAMS)).status).toBe(404)
    expect((await PATCH(makePatch({}), PARAMS)).status).toBe(400)
  })

  it('returns 500 on other update errors', async () => {
    mockUpdate.mockRejectedValue(new Error('DB error'))
    const res = await PATCH(makePatch({ name: 'X' }), PARAMS)
    expect(res.status).toBe(500)
    expect((await res.json()).error).toBe('DB error')
  })
})

describe('DELETE /api/admin/shelving/warehouses/[id]', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mockAuth.mockResolvedValue(ADMIN as any)
    mockHasScope.mockReturnValue(true)
    mockRemove.mockResolvedValue({ ok: true, warehouse: WAREHOUSE } as any)
  })

  it('returns 401 when not authenticated', async () => {
    mockAuth.mockResolvedValue(null)
    expect((await DELETE(makeDelete(), PARAMS)).status).toBe(401)
  })

  it('returns 403 without shelving:write', async () => {
    mockHasScope.mockReturnValue(false)
    expect((await DELETE(makeDelete(), PARAMS)).status).toBe(403)
  })

  it('removes through the warehouses lib and returns ok:true', async () => {
    const res = await DELETE(makeDelete(), PARAMS)
    expect(res.status).toBe(200)
    expect((await res.json()).ok).toBe(true)
    expect(mockRemove).toHaveBeenCalledWith(WH_ID)
  })

  it('passes the refusal through while bins remain', async () => {
    mockRemove.mockResolvedValue({ ok: false, error: 'It still has 3 shelf locations', status: 409 })
    const res = await DELETE(makeDelete(), PARAMS)
    expect(res.status).toBe(409)
    expect((await res.json()).error).toMatch(/shelf locations/)
  })

  it('returns 500 on other delete errors', async () => {
    mockRemove.mockRejectedValue(new Error('Unexpected failure'))
    expect((await DELETE(makeDelete(), PARAMS)).status).toBe(500)
  })
})
