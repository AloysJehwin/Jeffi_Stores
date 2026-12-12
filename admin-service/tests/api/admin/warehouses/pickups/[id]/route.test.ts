import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn() }))
vi.mock('@/lib/warehouses/pickups', () => ({ cancelPickup: vi.fn(), reschedulePickup: vi.fn() }))

import { PATCH, DELETE } from '@admin/app/api/(admin)/admin/warehouses/pickups/[id]/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { cancelPickup, reschedulePickup } from '@/lib/warehouses/pickups'
import { admin, params, req } from '../../_helpers'

const auth = vi.mocked(authenticateAdmin)
const has = vi.mocked(hasScope)

describe('/api/admin/warehouses/pickups/[id]', () => {
  beforeEach(() => vi.clearAllMocks())

  it('401 and 403 on both verbs, delhivery:write opens them', async () => {
    auth.mockResolvedValue(null)
    expect((await PATCH(req('PATCH', { date: '2026-12-20' }), params())).status).toBe(401)
    auth.mockResolvedValue(admin)
    has.mockReturnValue(false)
    expect((await DELETE(req('DELETE'), params())).status).toBe(403)
    has.mockImplementation((_r, _s, scope) => scope === 'delhivery:write')
    vi.mocked(cancelPickup).mockResolvedValue({ ok: true })
    expect((await DELETE(req('DELETE'), params())).status).toBe(200)
  })
  it('PATCH: 400 on a bad date, reschedules otherwise', async () => {
    auth.mockResolvedValue(admin)
    has.mockReturnValue(true)
    expect((await PATCH(req('PATCH', { date: 'soon' }), params())).status).toBe(400)
    vi.mocked(reschedulePickup).mockResolvedValue({ ok: true, pickupId: 'P2' })
    const res = await PATCH(req('PATCH', { date: '2026-12-21', slot: '16:00' }), params())
    expect(res.status).toBe(200)
    expect(reschedulePickup).toHaveBeenCalledWith(expect.any(String), { date: '2026-12-21', slot: '16:00' })
  })
  it('PATCH: provider refusal keeps its status and details', async () => {
    auth.mockResolvedValue(admin)
    has.mockReturnValue(true)
    vi.mocked(reschedulePickup).mockResolvedValue({ ok: false, error: 'rejected', status: 422, details: 'd' })
    const res = await PATCH(req('PATCH', { date: '2026-12-21' }), params())
    expect(res.status).toBe(422)
    expect((await res.json()).details).toBe('d')
  })
  it('DELETE: 409 when it cannot be cancelled', async () => {
    auth.mockResolvedValue(admin)
    has.mockReturnValue(true)
    vi.mocked(cancelPickup).mockResolvedValue({ ok: false, error: 'only pending', status: 409 })
    expect((await DELETE(req('DELETE'), params())).status).toBe(409)
  })
})
