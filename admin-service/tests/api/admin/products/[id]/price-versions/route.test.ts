import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/catalog/price-versions', () => ({ getPriceVersions: vi.fn() }))
vi.mock('@/lib/i18n/api-text', () => ({ adminApi: vi.fn(async (k: string) => k) }))

import { GET } from '@admin/app/api/(admin)/admin/products/[id]/price-versions/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { getPriceVersions } from '@/lib/catalog/price-versions'

const mockAuth = vi.mocked(authenticateAdmin)
const mockRead = vi.mocked(getPriceVersions)
const staff = (...scopes: string[]) => mockAuth.mockResolvedValue({ adminId: 'a1', username: 'x', role: 'moderator', scopes } as any)
const call = (query = '') => GET(new NextRequest(`http://localhost/api/admin/products/p1/price-versions${query}`), { params: Promise.resolve({ id: 'p1' }) })

beforeEach(() => vi.clearAllMocks())

describe('GET /api/admin/products/[id]/price-versions', () => {
  it('needs a sign-in and products:read', async () => {
    mockAuth.mockResolvedValue(null)
    expect((await call()).status).toBe(401)
    staff('orders:read')
    expect((await call()).status).toBe(403)
    expect(mockRead).not.toHaveBeenCalled()
  })

  it('leaves suppliers\' prices out for who may not see purchasing', async () => {
    mockRead.mockResolvedValue({ hasVariants: false, items: [], item: 'product', lines: [], saves: [] })
    staff('products:read')
    expect((await call('?item=v1')).status).toBe(200)
    expect(mockRead).toHaveBeenCalledWith('p1', { item: 'v1', suppliers: false })
    staff('products:read', 'inventory:read')
    await call()
    expect(mockRead).toHaveBeenLastCalledWith('p1', { item: null, suppliers: true })
  })

  it('answers 404 for an unknown product', async () => {
    staff('products:read')
    mockRead.mockResolvedValue(null)
    expect((await call()).status).toBe(404)
  })
})
