import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/warehouses/assignments', () => ({ updateAssignment: vi.fn() }))

import { PATCH } from '@admin/app/api/(admin)/admin/warehouses/products/[id]/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { updateAssignment } from '@/lib/warehouses/assignments'
import { admin, denied, params, req } from '../../_helpers'

const gate = vi.mocked(requireAdminScope)

describe('PATCH /api/admin/warehouses/products/[id]', () => {
  beforeEach(() => vi.clearAllMocks())

  it('401 / 403 from the gate', async () => {
    gate.mockResolvedValue(denied.unauthorized())
    expect((await PATCH(req('PATCH', {}), params())).status).toBe(401)
    gate.mockResolvedValue(denied.forbidden())
    expect((await PATCH(req('PATCH', {}), params())).status).toBe(403)
  })
  it('400 on negative stock', async () => {
    gate.mockResolvedValue(admin)
    expect((await PATCH(req('PATCH', { stock_quantity: -1 }), params())).status).toBe(400)
  })
  it('404 for an unknown assignment, 200 otherwise', async () => {
    gate.mockResolvedValue(admin)
    vi.mocked(updateAssignment).mockResolvedValueOnce(false)
    expect((await PATCH(req('PATCH', { stock_quantity: 3 }), params())).status).toBe(404)
    vi.mocked(updateAssignment).mockResolvedValueOnce(true)
    expect((await PATCH(req('PATCH', { is_primary: true }), params())).status).toBe(200)
  })
})
