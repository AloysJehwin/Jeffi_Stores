import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/warehouses/assignments', () => ({ listAssignments: vi.fn(), bulkAssign: vi.fn(), resolveRefs: vi.fn(), unassign: vi.fn() }))

import { GET, POST, DELETE } from '@admin/app/api/(admin)/admin/warehouses/products/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { listAssignments, bulkAssign, resolveRefs, unassign } from '@/lib/warehouses/assignments'
import { admin, denied, ID, ID2, req } from '../_helpers'

const gate = vi.mocked(requireAdminScope)

describe('/api/admin/warehouses/products', () => {
  beforeEach(() => vi.clearAllMocks())

  it('GET: 401 / 403 from the gate', async () => {
    gate.mockResolvedValue(denied.unauthorized())
    expect((await GET(req('GET'))).status).toBe(401)
    gate.mockResolvedValue(denied.forbidden())
    expect((await GET(req('GET'))).status).toBe(403)
    expect(gate).toHaveBeenCalledWith(expect.anything(), 'warehouses:read')
  })
  it('GET: passes the filters', async () => {
    gate.mockResolvedValue(admin)
    vi.mocked(listAssignments).mockResolvedValue({ rows: [], total: 0, page: 1, pageSize: 25 })
    const res = await GET(req('GET', undefined, `/products?q=bolt&warehouseId=${ID}&unassigned=1&page=2`))
    expect(res.status).toBe(200)
    expect(listAssignments).toHaveBeenCalledWith(expect.objectContaining({ search: 'bolt', warehouseId: ID, unassigned: true, page: 2 }))
  })
  it('POST: needs warehouses:write and a warehouse id', async () => {
    gate.mockResolvedValue(denied.forbidden())
    expect((await POST(req('POST', {}))).status).toBe(403)
    gate.mockResolvedValue(admin)
    expect((await POST(req('POST', { refs: ['product:x'] }))).status).toBe(400)
  })
  it('POST: 400 when nothing resolves', async () => {
    gate.mockResolvedValue(admin)
    vi.mocked(resolveRefs).mockResolvedValue([])
    expect((await POST(req('POST', { warehouseId: ID, refs: ['junk'] }))).status).toBe(400)
  })
  it('POST: assigns refs and grains', async () => {
    gate.mockResolvedValue(admin)
    vi.mocked(resolveRefs).mockResolvedValue([{ productId: ID }])
    vi.mocked(bulkAssign).mockResolvedValue(2)
    const res = await POST(req('POST', { warehouseId: ID2, refs: [`product:${ID}`], grains: [{ productId: ID2 }], primary: true, stock: 5 }))
    expect(res.status).toBe(200)
    expect(bulkAssign).toHaveBeenCalledWith([{ productId: ID2 }, { productId: ID }], ID2, { primary: true, stock: 5 })
  })
  it('DELETE: validates and unassigns', async () => {
    gate.mockResolvedValue(admin)
    expect((await DELETE(req('DELETE', { ids: [] }))).status).toBe(400)
    vi.mocked(unassign).mockResolvedValue(1)
    expect((await (await DELETE(req('DELETE', { ids: [ID] }))).json()).removed).toBe(1)
  })
})
