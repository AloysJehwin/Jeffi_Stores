import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/packing/boxes', () => ({ listBoxes: vi.fn() }))
import { GET } from '@admin/app/api/(admin)/admin/products/package-types/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { listBoxes } from '@/lib/packing/boxes'

const req = () => new NextRequest('http://localhost/api/admin/products/package-types')

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'admin', scopes: [] } as any)
})

describe('GET /api/admin/products/package-types', () => {
  it('is refused without a session (401) or the products:read scope (403)', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'no' }, { status: 401 }))
    expect((await GET(req())).status).toBe(401)
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await GET(req())).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'products:read')
  })

  it('lists only active packages that have a code', async () => {
    vi.mocked(listBoxes).mockResolvedValue([
      { code: 'drill_box', name: 'Drill box', kind: 'box', lengthCm: 40, breadthCm: 30, heightCm: 15, maxWeightGrams: 9000, tareGrams: 100 },
      { code: null, name: 'Loose', kind: 'box', lengthCm: 1, breadthCm: 1, heightCm: 1, maxWeightGrams: null },
    ] as any)
    const body = await (await GET(req())).json()
    expect(listBoxes).toHaveBeenCalledWith({ activeOnly: true })
    expect(body.packageTypes).toEqual([{ code: 'drill_box', name: 'Drill box', kind: 'box', lengthCm: 40, breadthCm: 30, heightCm: 15, maxWeightGrams: 9000 }])
  })
})
