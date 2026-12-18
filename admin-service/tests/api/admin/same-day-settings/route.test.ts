import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ queryMany: vi.fn() }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ resolveTenantId: vi.fn(async () => null) }))
vi.mock('@/lib/shipping/providers', () => ({ enabledProviders: vi.fn(async () => [{ id: 'delhivery', label: 'Delhivery' }]) }))
vi.mock('@/lib/shipping/same-day', () => ({ loadSameDaySettings: vi.fn(), saveSameDaySettings: vi.fn() }))

import { GET, PUT } from '@admin/app/api/(admin)/admin/same-day-settings/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryMany } from '@/lib/shared/db'
import { loadSameDaySettings, saveSameDaySettings } from '@/lib/shipping/same-day'
import { SAME_DAY_DEFAULTS } from '@/lib/shipping/same-day-settings'

const WH = '22222222-2222-4222-8222-222222222222'
const admin = { adminId: 'a1', role: 'admin', scopes: ['settings:write'] }
const valid = { ...SAME_DAY_DEFAULTS, enabled: true, warehouseId: WH, cutoff: '13:00', deliverBy: '21:00', markupFlat: 40, pincodes: ['492001'] }

const put = (body: unknown) =>
  PUT(new NextRequest('http://localhost/api/admin/same-day-settings', { method: 'PUT', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(authenticateAdmin).mockResolvedValue(admin as any)
  vi.mocked(hasScope).mockReturnValue(true)
  vi.mocked(loadSameDaySettings).mockResolvedValue(SAME_DAY_DEFAULTS)
  vi.mocked(queryMany).mockResolvedValue([{ id: WH, name: 'Raipur', pincode: '492001', is_default: true, delhivery_synced: true }] as any)
})

describe('GET /api/admin/same-day-settings', () => {
  it('401 without a session, 403 without settings:write', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValueOnce(null)
    expect((await GET(new NextRequest('http://localhost/x'))).status).toBe(401)
    vi.mocked(hasScope).mockReturnValueOnce(false)
    expect((await GET(new NextRequest('http://localhost/x'))).status).toBe(403)
  })

  it('returns the settings, warehouses and whether Delhivery is connected', async () => {
    const body = await (await GET(new NextRequest('http://localhost/x'))).json()
    expect(body.settings).toEqual(SAME_DAY_DEFAULTS)
    expect(body.warehouses).toHaveLength(1)
    expect(body.delhiveryConnected).toBe(true)
  })
})

describe('PUT /api/admin/same-day-settings', () => {
  it('saves valid settings', async () => {
    const res = await put({ settings: valid })
    expect(res.status).toBe(200)
    expect(saveSameDaySettings).toHaveBeenCalledWith(expect.objectContaining({ enabled: true, cutoff: '13:00', markupFlat: 40 }))
  })

  it('refuses a delivery time before the cut-off', async () => {
    const res = await put({ settings: { ...valid, cutoff: '22:00', deliverBy: '21:00' } })
    expect(res.status).toBe(400)
    expect(saveSameDaySettings).not.toHaveBeenCalled()
  })

  it('refuses a warehouse that is not one of the store\u2019s active ones', async () => {
    vi.mocked(queryMany).mockResolvedValue([] as any)
    const res = await put({ settings: valid })
    expect(res.status).toBe(400)
    expect(saveSameDaySettings).not.toHaveBeenCalled()
  })

  it('403 without settings:write', async () => {
    vi.mocked(hasScope).mockReturnValue(false)
    expect((await put({ settings: valid })).status).toBe(403)
  })
})
