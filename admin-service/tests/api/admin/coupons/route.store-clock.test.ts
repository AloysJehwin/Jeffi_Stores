import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/i18n/content/save', () => ({ trackTranslations: vi.fn(async () => vi.fn(async () => {})) }))
vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ queryMany: vi.fn(), queryOne: vi.fn(), query: vi.fn(), queryCount: vi.fn() }))
vi.mock('@/lib/region/store-region-server', async importOriginal => ({
  ...(await importOriginal<object>()),
  getStoreRegion: vi.fn(),
}))

import { POST } from '@admin/app/api/(admin)/admin/coupons/route'
import { PATCH } from '@admin/app/api/(admin)/admin/coupons/[id]/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryMany } from '@/lib/shared/db'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { INDIA_REGION } from '@/lib/region/store-region'

const GERMANY = { ...INDIA_REGION, country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }
const ID = 'cccccccc-cccc-cccc-cccc-cccccccccccc'
const req = (url: string, body: unknown, method = 'POST') =>
  new NextRequest(new Request(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }))
const create = (body: Record<string, unknown>) =>
  POST(req('http://localhost/api/admin/coupons', { code: 'NEWYEAR', discount_type: 'percentage', discount_value: 10, ...body }))
const params = () => vi.mocked(queryMany).mock.calls[0][1] as unknown[]

describe('coupon times typed on the store clock', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(authenticateAdmin).mockResolvedValue({ adminId: 'a1', role: 'super_admin', scopes: ['coupons'] } as any)
    vi.mocked(hasScope).mockReturnValue(true)
    vi.mocked(queryMany).mockResolvedValue([{ id: ID }] as any)
  })

  it('ends a German coupon at 23:45 in Berlin', async () => {
    vi.mocked(getStoreRegion).mockResolvedValue(GERMANY as any)
    expect((await create({ valid_until: '2026-12-31T23:45' })).status).toBe(201)
    expect(params()[8]).toBeNull()
    expect(params()[9]).toBe('2026-12-31T22:45:00.000Z')
  })

  it('starts and ends an Indian coupon on the Indian clock', async () => {
    vi.mocked(getStoreRegion).mockResolvedValue(INDIA_REGION)
    expect((await create({ valid_from: '2026-12-31T10:00', valid_until: '2026-12-31T23:45' })).status).toBe(201)
    expect(params()[8]).toBe('2026-12-31T04:30:00.000Z')
    expect(params()[9]).toBe('2026-12-31T18:15:00.000Z')
  })

  it('passes a moment that names its zone through without reading the region', async () => {
    expect((await create({ valid_until: '2026-12-31T22:45:00.000Z' })).status).toBe(201)
    expect(getStoreRegion).not.toHaveBeenCalled()
    expect(params()[9]).toBe('2026-12-31T22:45:00.000Z')
  })

  it('moves a German coupon start on update', async () => {
    vi.mocked(getStoreRegion).mockResolvedValue(GERMANY as any)
    const res = await PATCH(req(`http://localhost/api/admin/coupons/${ID}`, { valid_from: '2026-07-01T10:00', description: '2026-07-01T10:00' }, 'PATCH'), {
      params: Promise.resolve({ id: ID }),
    } as any)
    expect(res.status).toBe(200)
    expect(params()).toEqual(['2026-07-01T10:00', '2026-07-01T08:00:00.000Z', ID])
  })
})
