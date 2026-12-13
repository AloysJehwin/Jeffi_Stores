import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/warehouses/routing-settings', () => ({ loadRoutingSettings: vi.fn(), saveRoutingSettings: vi.fn() }))
vi.mock('@/lib/warehouses/routing', () => ({ listMismatches: vi.fn() }))

import { GET, PUT } from '@admin/app/api/(admin)/admin/warehouses/routing/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { loadRoutingSettings, saveRoutingSettings } from '@/lib/warehouses/routing-settings'
import { listMismatches } from '@/lib/warehouses/routing'
import { DEFAULT_ROUTING } from '@/lib/warehouses/types'
import { admin, denied, req } from '../_helpers'

const gate = vi.mocked(requireAdminScope)

describe('/api/admin/warehouses/routing', () => {
  beforeEach(() => vi.clearAllMocks())

  it('GET: 401 / 403 from the gate', async () => {
    gate.mockResolvedValue(denied.unauthorized())
    expect((await GET(req('GET'))).status).toBe(401)
    gate.mockResolvedValue(denied.forbidden())
    expect((await GET(req('GET'))).status).toBe(403)
  })
  it('GET: settings and mismatches', async () => {
    gate.mockResolvedValue(admin)
    vi.mocked(loadRoutingSettings).mockResolvedValue(DEFAULT_ROUTING)
    vi.mocked(listMismatches).mockResolvedValue([])
    const body = await (await GET(req('GET'))).json()
    expect(body.settings.strategy).toBe('majority')
    expect(body.mismatches).toEqual([])
  })
  it('PUT: needs warehouses:write', async () => {
    gate.mockResolvedValue(denied.forbidden())
    expect((await PUT(req('PUT', DEFAULT_ROUTING))).status).toBe(403)
    expect(gate).toHaveBeenCalledWith(expect.anything(), 'warehouses:write')
  })
  it('PUT: 400 on an unknown strategy', async () => {
    gate.mockResolvedValue(admin)
    expect((await PUT(req('PUT', { ...DEFAULT_ROUTING, strategy: 'random' }))).status).toBe(400)
  })
  it('PUT: saves', async () => {
    gate.mockResolvedValue(admin)
    vi.mocked(saveRoutingSettings).mockImplementation(async s => s)
    const res = await PUT(req('PUT', { ...DEFAULT_ROUTING, autoAssign: true }))
    expect(res.status).toBe(200)
    expect((await res.json()).settings.autoAssign).toBe(true)
  })
})
