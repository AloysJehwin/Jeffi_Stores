import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/admin/search/components', () => ({ adminComponentEntries: vi.fn() }))

import { GET } from '@admin/app/api/(admin)/admin/search/anchors/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { adminComponentEntries } from '@/lib/admin/search/components'

const mockSession = vi.mocked(authenticateAdmin)
const get = () => GET(new NextRequest('http://localhost/api/admin/search/anchors?l=en'))
const mockEntries = vi.mocked(adminComponentEntries)

const entry = { id: 'component:/admin/x#c=a', kind: 'component' as const, label: 'A', href: '/admin/x#c=a', anchor: 'a' }

beforeEach(() => {
  vi.clearAllMocks()
  mockSession.mockResolvedValue({ role: 'staff', scopes: ['orders:read'], lockedScopes: ['gst:read'] } as any)
  mockEntries.mockResolvedValue([entry])
})

describe('GET /api/admin/search/anchors', () => {
  it('returns 401 without an admin', async () => {
    mockSession.mockResolvedValue(null as any)
    expect((await get()).status).toBe(401)
    expect(mockEntries).not.toHaveBeenCalled()
  })

  it("builds the entries from the session's own scopes, cached privately", async () => {
    const res = await get()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ entries: [entry] })
    expect(res.headers.get('cache-control')).toBe('private, max-age=300')
    expect(mockEntries).toHaveBeenCalledWith({ role: 'staff', scopes: ['orders:read'], lockedScopes: ['gst:read'] })
  })

  it('answers an empty list when building fails', async () => {
    mockEntries.mockRejectedValue(new Error('boom'))
    const res = await get()
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ entries: [] })
  })
})
