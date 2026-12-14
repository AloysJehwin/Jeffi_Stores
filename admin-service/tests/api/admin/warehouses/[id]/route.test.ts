import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/warehouses/warehouses', () => ({ getWarehouse: vi.fn(), updateWarehouse: vi.fn(), setWarehouseActive: vi.fn(), removeWarehouse: vi.fn() }))
vi.mock('@/lib/warehouses/routing', () => ({ recomputeOpenOrders: vi.fn().mockResolvedValue(0) }))

import { GET, PATCH, DELETE } from '@admin/app/api/(admin)/admin/warehouses/[id]/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { getWarehouse, updateWarehouse, setWarehouseActive, removeWarehouse } from '@/lib/warehouses/warehouses'
import { admin, denied, params, req } from '../_helpers'

const gate = vi.mocked(requireAdminScope)

describe('/api/admin/warehouses/[id]', () => {
  beforeEach(() => vi.clearAllMocks())

  it('GET: 401 and 403 come from the gate', async () => {
    gate.mockResolvedValue(denied.unauthorized())
    expect((await GET(req('GET'), params())).status).toBe(401)
    gate.mockResolvedValue(denied.forbidden())
    expect((await GET(req('GET'), params())).status).toBe(403)
    expect(gate).toHaveBeenCalledWith(expect.anything(), 'warehouses:read')
  })
  it('GET: 404 and success', async () => {
    gate.mockResolvedValue(admin)
    vi.mocked(getWarehouse).mockResolvedValueOnce(null)
    expect((await GET(req('GET'), params())).status).toBe(404)
    vi.mocked(getWarehouse).mockResolvedValueOnce({ id: 'w' } as never)
    expect((await (await GET(req('GET'), params())).json()).warehouse.id).toBe('w')
  })
  it('PATCH: needs warehouses:write', async () => {
    gate.mockResolvedValue(denied.forbidden())
    expect((await PATCH(req('PATCH', { name: 'x' }), params())).status).toBe(403)
    expect(gate).toHaveBeenCalledWith(expect.anything(), 'warehouses:write')
  })
  it('PATCH: 400 on a bad pincode, 400 when empty', async () => {
    gate.mockResolvedValue(admin)
    expect((await PATCH(req('PATCH', { pincode: '1' }), params())).status).toBe(400)
    expect((await PATCH(req('PATCH', {}), params())).status).toBe(400)
  })
  it('PATCH: updates fields and toggles active', async () => {
    gate.mockResolvedValue(admin)
    vi.mocked(updateWarehouse).mockResolvedValue({ ok: true, warehouse: { id: 'w' } } as never)
    vi.mocked(setWarehouseActive).mockResolvedValue({ ok: true, warehouse: { id: 'w' } } as never)
    vi.mocked(getWarehouse).mockResolvedValue({ id: 'w', name: 'n' } as never)
    const res = await PATCH(req('PATCH', { name: 'n', is_active: false }), params())
    expect(res.status).toBe(200)
    expect(updateWarehouse).toHaveBeenCalledWith(expect.any(String), { name: 'n' })
    expect(setWarehouseActive).toHaveBeenCalledWith(expect.any(String), false)
  })
  it('PATCH: passes a refusal through', async () => {
    gate.mockResolvedValue(admin)
    vi.mocked(updateWarehouse).mockResolvedValue({ ok: false, error: 'nope', status: 404 })
    expect((await PATCH(req('PATCH', { name: 'n' }), params())).status).toBe(404)
  })
  it('PATCH: refuses a code change once shelf labels use the code', async () => {
    gate.mockResolvedValue(admin)
    vi.mocked(updateWarehouse).mockResolvedValue({ ok: false, error: 'The code is locked: shelf labels already use it', status: 409 })
    const res = await PATCH(req('PATCH', { code: 'NEW' }), params())
    expect(res.status).toBe(409)
    expect((await res.json()).error).toMatch(/locked/)
    expect(setWarehouseActive).not.toHaveBeenCalled()
  })
  it('DELETE: refusal and success', async () => {
    gate.mockResolvedValue(denied.unauthorized())
    expect((await DELETE(req('DELETE'), params())).status).toBe(401)
    gate.mockResolvedValue(admin)
    vi.mocked(removeWarehouse).mockResolvedValueOnce({ ok: false, error: 'has orders', status: 409 })
    expect((await DELETE(req('DELETE'), params())).status).toBe(409)
    vi.mocked(removeWarehouse).mockResolvedValueOnce({ ok: true, warehouse: {} } as never)
    expect((await DELETE(req('DELETE'), params())).status).toBe(200)
  })
})
