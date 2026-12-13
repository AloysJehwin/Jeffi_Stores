import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/warehouses/routing', () => ({ splitShipment: vi.fn(), unsplit: vi.fn() }))
vi.mock('@/lib/warehouses/order-routing', () => ({ getOrderRouting: vi.fn().mockResolvedValue({ orderId: 'o' }) }))

import { POST, DELETE } from '@admin/app/api/(admin)/admin/warehouses/orders/[id]/split/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { splitShipment, unsplit } from '@/lib/warehouses/routing'
import { admin, denied, params, req } from '../../../_helpers'

const gate = vi.mocked(requireAdminScope)

describe('/api/admin/warehouses/orders/[id]/split', () => {
  beforeEach(() => vi.clearAllMocks())

  it('401 / 403 from the gate on both verbs', async () => {
    gate.mockResolvedValue(denied.unauthorized())
    expect((await POST(req('POST', {}), params())).status).toBe(401)
    gate.mockResolvedValue(denied.forbidden())
    expect((await DELETE(req('DELETE'), params())).status).toBe(403)
    expect(gate).toHaveBeenCalledWith(expect.anything(), 'warehouses:write')
  })
  it('POST: splits, or 409 with the reason', async () => {
    gate.mockResolvedValue(admin)
    vi.mocked(splitShipment).mockResolvedValueOnce({ ok: true, moved: 2 })
    expect((await (await POST(req('POST', {}), params())).json()).moved).toBe(2)
    vi.mocked(splitShipment).mockResolvedValueOnce({ ok: false, error: 'off' })
    const res = await POST(req('POST', {}), params())
    expect(res.status).toBe(409)
    expect((await res.json()).error).toBe('off')
  })
  it('DELETE: undoes the split', async () => {
    gate.mockResolvedValue(admin)
    vi.mocked(unsplit).mockResolvedValue(3)
    expect((await (await DELETE(req('DELETE'), params())).json()).cleared).toBe(3)
  })
  it('500 on a failure', async () => {
    gate.mockResolvedValue(admin)
    vi.mocked(splitShipment).mockRejectedValue(new Error('x'))
    expect((await POST(req('POST', {}), params())).status).toBe(500)
  })
})
