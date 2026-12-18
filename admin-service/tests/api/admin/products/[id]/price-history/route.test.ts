import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn() }))
vi.mock('@/lib/catalog/price-history', () => ({ getPriceHistory: vi.fn() }))
vi.mock('@/lib/i18n/api-text', () => ({ adminApi: vi.fn(async (k: string) => k) }))

import { GET } from '@admin/app/api/(admin)/admin/products/[id]/price-history/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { getPriceHistory } from '@/lib/catalog/price-history'

const mockAuth = vi.mocked(authenticateAdmin)
const mockHasScope = vi.mocked(hasScope)
const mockHistory = vi.mocked(getPriceHistory)

const admin = { adminId: 'a1', username: 'admin', role: 'super_admin', scopes: ['products'] }
const call = (id = 'prod-1') =>
  GET(new NextRequest(`http://localhost/api/admin/products/${id}/price-history`), { params: Promise.resolve({ id }) })

beforeEach(() => vi.clearAllMocks())

describe('GET /api/admin/products/[id]/price-history', () => {
  it('returns 401 when not authenticated', async () => {
    mockAuth.mockResolvedValue(null)
    expect((await call()).status).toBe(401)
  })

  it('needs products:read', async () => {
    mockAuth.mockResolvedValue(admin as any)
    mockHasScope.mockReturnValue(false)
    expect((await call()).status).toBe(403)
    expect(mockHasScope).toHaveBeenCalledWith('super_admin', ['products'], 'products:read')
    expect(mockHistory).not.toHaveBeenCalled()
  })

  it('returns 404 for an unknown product', async () => {
    mockAuth.mockResolvedValue(admin as any)
    mockHasScope.mockReturnValue(true)
    mockHistory.mockResolvedValue(null)
    expect((await call()).status).toBe(404)
  })

  it('returns the history', async () => {
    mockAuth.mockResolvedValue(admin as any)
    mockHasScope.mockReturnValue(true)
    const data = { hasVariants: false, levels: [], changes: [] }
    mockHistory.mockResolvedValue(data)
    const res = await call('prod-9')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(data)
    expect(mockHistory).toHaveBeenCalledWith('prod-9')
  })
})
