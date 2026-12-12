import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn() }))
vi.mock('@/lib/warehouses/pickups', () => ({ pollPickupStatuses: vi.fn() }))

import { POST } from '@admin/app/api/(admin)/admin/warehouses/pickups/poll/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { pollPickupStatuses } from '@/lib/warehouses/pickups'
import { admin, req } from '../../_helpers'

const auth = vi.mocked(authenticateAdmin)
const has = vi.mocked(hasScope)

describe('POST /api/admin/warehouses/pickups/poll', () => {
  beforeEach(() => vi.clearAllMocks())

  it('401 and 403', async () => {
    auth.mockResolvedValue(null)
    expect((await POST(req('POST', {}))).status).toBe(401)
    auth.mockResolvedValue(admin)
    has.mockReturnValue(false)
    expect((await POST(req('POST', {}))).status).toBe(403)
  })
  it('polls with warehouses:write or delhivery:write', async () => {
    auth.mockResolvedValue(admin)
    has.mockImplementation((_r, _s, scope) => scope === 'delhivery:write')
    vi.mocked(pollPickupStatuses).mockResolvedValue({ checked: 3, updated: 1 })
    expect(await (await POST(req('POST', {}))).json()).toEqual({ checked: 3, updated: 1 })
  })
  it('500 on a failure', async () => {
    auth.mockResolvedValue(admin)
    has.mockReturnValue(true)
    vi.mocked(pollPickupStatuses).mockRejectedValue(new Error('x'))
    expect((await POST(req('POST', {}))).status).toBe(500)
  })
})
