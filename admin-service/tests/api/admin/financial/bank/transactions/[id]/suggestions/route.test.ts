import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/finance/bank-reconciliation/engine', () => ({ lineSuggestions: vi.fn(), searchForLine: vi.fn() }))

import { GET } from '@admin/app/api/(admin)/admin/financial/bank/transactions/[id]/suggestions/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { lineSuggestions, searchForLine } from '@/lib/finance/bank-reconciliation/engine'

const ID = '11111111-1111-4111-8111-111111111111'
const get = (qs = '', id = ID) => GET(new NextRequest(`http://localhost/api/admin/financial/bank/transactions/${id}/suggestions${qs}`), { params: Promise.resolve({ id }) })

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1' } as any)
})

describe('GET /api/admin/financial/bank/transactions/[id]/suggestions', () => {
  it.each([[401], [403]])('passes through the %i from requireAdminScope', async (status) => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }) as any)
    expect((await get()).status).toBe(status)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'financial:read')
    expect(lineSuggestions).not.toHaveBeenCalled()
  })

  it('404s an id that is not a uuid', async () => {
    const res = await get('?q=acme', 't1')
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'not_found' })
    expect(lineSuggestions).not.toHaveBeenCalled()
    expect(searchForLine).not.toHaveBeenCalled()
  })

  it('returns the suggestions for the line', async () => {
    vi.mocked(lineSuggestions).mockResolvedValue([{ tier: 'sure' }] as any)
    const res = await get()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ suggestions: [{ tier: 'sure' }] })
    expect(lineSuggestions).toHaveBeenCalledWith(ID)
    expect(searchForLine).not.toHaveBeenCalled()
  })

  it('searches instead with ?q=', async () => {
    vi.mocked(searchForLine).mockResolvedValue([{ id: 'e1' }] as any)
    const res = await get('?q=EXP-0001')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ records: [{ id: 'e1' }] })
    expect(searchForLine).toHaveBeenCalledWith(ID, 'EXP-0001')
    expect(lineSuggestions).not.toHaveBeenCalled()
  })

  it('404s a line that is gone', async () => {
    vi.mocked(lineSuggestions).mockResolvedValue(null)
    vi.mocked(searchForLine).mockResolvedValue(null)
    expect((await get()).status).toBe(404)
    expect((await get('?q=acme')).status).toBe(404)
  })
})
