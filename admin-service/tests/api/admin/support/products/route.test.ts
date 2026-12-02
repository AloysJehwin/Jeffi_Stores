import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/support/http', () => ({ adminFor: vi.fn() }))
vi.mock('@/lib/support/inbox/catalog', () => ({ searchCatalog: vi.fn() }))

import { GET } from '@admin/app/api/(admin)/admin/support/products/route'
import { adminFor } from '@/lib/support/http'
import { searchCatalog } from '@/lib/support/inbox/catalog'

const req = (q?: string) => new NextRequest(`http://localhost/api/admin/support/products${q === undefined ? '' : `?q=${q}`}`)
const deny = (status: number) => NextResponse.json({ error: 'no' }, { status })

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(adminFor).mockResolvedValue({ adminId: 'a1' } as any)
})

describe('GET /api/admin/support/products', () => {
  it('rejects unauthenticated and missing customers:read', async () => {
    vi.mocked(adminFor).mockResolvedValueOnce(deny(401))
    expect((await GET(req('x'))).status).toBe(401)
    vi.mocked(adminFor).mockResolvedValueOnce(deny(403))
    expect((await GET(req('x'))).status).toBe(403)
    expect(adminFor).toHaveBeenCalledWith(expect.anything(), 'customers:read')
    expect(searchCatalog).not.toHaveBeenCalled()
  })

  it('searches the catalog with the query, capped at 10', async () => {
    vi.mocked(searchCatalog).mockResolvedValue([{ id: 'p1' }] as any)
    expect(await (await GET(req('hammer'))).json()).toEqual({ products: [{ id: 'p1' }] })
    expect(searchCatalog).toHaveBeenCalledWith('hammer', 10)
  })

  it('searches with an empty query when none is given', async () => {
    vi.mocked(searchCatalog).mockResolvedValue([])
    await GET(req())
    expect(searchCatalog).toHaveBeenCalledWith('', 10)
  })

  it('reports a failure readably', async () => {
    vi.mocked(searchCatalog).mockRejectedValue(new Error('db'))
    expect((await GET(req('x'))).status).toBe(500)
  })
})
