import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/admin/search/entities', () => ({ searchAdminEntities: vi.fn() }))

import { GET } from '@admin/app/api/(admin)/admin/search/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { searchAdminEntities } from '@/lib/admin/search/entities'

const mockAuth = vi.mocked(authenticateAdmin)
const mockSearch = vi.mocked(searchAdminEntities)

const admin = { adminId: 'a1', username: 'admin', role: 'super_admin', scopes: ['orders:read'] }

function makeGet(params: Record<string, string> = {}) {
  const url = new URL('http://localhost/api/admin/search')
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v))
  return new NextRequest(url)
}

beforeEach(() => {
  vi.clearAllMocks()
  mockAuth.mockResolvedValue(admin as any)
  mockSearch.mockResolvedValue([])
})

describe('GET /api/admin/search', () => {
  it('returns 401 without an admin', async () => {
    mockAuth.mockResolvedValue(null as any)
    const res = await GET(makeGet({ q: 'bolt' }))
    expect(res.status).toBe(401)
    expect(mockSearch).not.toHaveBeenCalled()
  })

  it('passes the trimmed query, role and scopes through', async () => {
    const groups = [{ type: 'orders', label: 'Orders', items: [{ id: '1', label: 'JS-1', href: '/admin/orders/1/view' }] }]
    mockSearch.mockResolvedValue(groups)
    const res = await GET(makeGet({ q: '  bolt  ' }))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ groups })
    expect(mockSearch).toHaveBeenCalledWith('bolt', 'super_admin', ['orders:read'])
  })

  it('slices the query to 100 characters', async () => {
    await GET(makeGet({ q: 'x'.repeat(150) }))
    expect(mockSearch).toHaveBeenCalledWith('x'.repeat(100), 'super_admin', ['orders:read'])
  })

  it('uses an empty query and scopes when missing', async () => {
    mockAuth.mockResolvedValue({ ...admin, scopes: undefined } as any)
    await GET(makeGet())
    expect(mockSearch).toHaveBeenCalledWith('', 'super_admin', [])
  })

  it('returns 500 with empty groups when the search throws', async () => {
    mockSearch.mockRejectedValue(new Error('boom'))
    const res = await GET(makeGet({ q: 'bolt' }))
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ groups: [] })
  })
})
