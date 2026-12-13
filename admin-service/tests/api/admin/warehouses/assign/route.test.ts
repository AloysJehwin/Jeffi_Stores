import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/warehouses/routing', () => ({ assignWarehouse: vi.fn(), assignSuggested: vi.fn() }))

import { POST } from '@admin/app/api/(admin)/admin/warehouses/assign/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { assignWarehouse, assignSuggested } from '@/lib/warehouses/routing'
import { admin, denied, ID, ID2, req } from '../_helpers'

const gate = vi.mocked(requireAdminScope)

describe('POST /api/admin/warehouses/assign', () => {
  beforeEach(() => vi.clearAllMocks())

  it('401 / 403 from the gate', async () => {
    gate.mockResolvedValue(denied.unauthorized())
    expect((await POST(req('POST', {}))).status).toBe(401)
    gate.mockResolvedValue(denied.forbidden())
    expect((await POST(req('POST', {}))).status).toBe(403)
    expect(gate).toHaveBeenCalledWith(expect.anything(), 'warehouses:write')
  })
  it('400 without orders, with neither or with both targets', async () => {
    gate.mockResolvedValue(admin)
    expect((await POST(req('POST', { orderIds: [], warehouseId: ID }))).status).toBe(400)
    expect((await POST(req('POST', { orderIds: [ID] }))).status).toBe(400)
    expect((await POST(req('POST', { orderIds: [ID], warehouseId: ID2, suggested: true }))).status).toBe(400)
  })
  it('assigns to one warehouse', async () => {
    gate.mockResolvedValue(admin)
    vi.mocked(assignWarehouse).mockResolvedValue({ assigned: 1, skipped: 0 })
    const res = await POST(req('POST', { orderIds: [ID], warehouseId: ID2 }))
    expect(res.status).toBe(200)
    expect(assignWarehouse).toHaveBeenCalledWith([ID], ID2)
  })
  it('assigns each to its suggestion', async () => {
    gate.mockResolvedValue(admin)
    vi.mocked(assignSuggested).mockResolvedValue({ assigned: 1, skipped: 1 })
    expect((await (await POST(req('POST', { orderIds: [ID, ID2], suggested: true }))).json()).skipped).toBe(1)
  })
  it('500 on a failure', async () => {
    gate.mockResolvedValue(admin)
    vi.mocked(assignWarehouse).mockRejectedValue(new Error('Warehouse not found or inactive'))
    expect((await POST(req('POST', { orderIds: [ID], warehouseId: ID2 }))).status).toBe(500)
  })
})
