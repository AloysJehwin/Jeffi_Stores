import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ listContactsByQuery: vi.fn(), query: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
vi.mock('@controller/lib/outreach/contacts', () => ({ listContactsByQuery: m.listContactsByQuery }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: m.query }) }))

import { GET } from '@controller/app/api/(admin)/admin/ecom/outreach/contacts/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const get = (qs = '') => GET(new NextRequest('http://localhost/api/admin/ecom/outreach/contacts' + qs))
const LIST = '33333333-3333-4333-8333-333333333333'

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.listContactsByQuery.mockResolvedValue({ rows: [{ id: 'c1' }], total: 1, page: 1, pageSize: 50 })
  m.query.mockResolvedValue({ rows: [{ name: 'Chennai sweets' }] })
})

describe('/api/admin/ecom/outreach/contacts', () => {
  it('401 / 403 gates', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await get()).status).toBe(401)
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }))
    expect((await get()).status).toBe(403)
    vi.mocked(isPlatformAdmin).mockReturnValue(false)
    expect((await get()).status).toBe(403)
    expect(m.listContactsByQuery).not.toHaveBeenCalled()
  })

  it('400 on an unknown status or a bad page', async () => {
    expect((await get('?status=queued,bogus')).status).toBe(400)
    expect((await get('?page=0')).status).toBe(400)
    expect(m.listContactsByQuery).not.toHaveBeenCalled()
  })

  it('passes the filter params through; an old list=<uuid> link becomes the list name', async () => {
    const res = await get(`?tab=contacts&status=queued,no_answer&list=${LIST}&city=Madurai&q=sri&page=2&pageSize=20`)
    expect((await res.json()).total).toBe(1)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'ecom_outreach:read')
    expect(m.query).toHaveBeenCalledWith(expect.stringContaining('outreach_lists'), [LIST])
    const [program, q, page, pageSize] = m.listContactsByQuery.mock.calls[0]
    expect([program, page, pageSize]).toEqual(['showcase-offer', 2, 20])
    expect(q).toMatchObject({ list: 'Chennai sweets', city: 'Madurai', q: 'sri' })
    expect(q.status.split(/[,|]/).sort()).toEqual(['no_answer', 'queued'])
    expect(q.tab).toBeUndefined()
  })

  it('a list name passes as it is', async () => {
    await get('?list=nope')
    expect(m.query).not.toHaveBeenCalled()
    expect(m.listContactsByQuery.mock.calls[0][1]).toMatchObject({ list: 'nope' })
  })
})
