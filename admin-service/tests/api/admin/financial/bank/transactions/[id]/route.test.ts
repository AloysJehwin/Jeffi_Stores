import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/finance/bank-reconciliation/transactions', () => ({ getTransaction: vi.fn(), updateLine: vi.fn() }))

import { GET, PATCH } from '@admin/app/api/(admin)/admin/financial/bank/transactions/[id]/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { getTransaction, updateLine } from '@/lib/finance/bank-reconciliation/transactions'

const ID = '11111111-1111-4111-8111-111111111111'
const ctx = (id = ID) => ({ params: Promise.resolve({ id }) })
const url = (id = ID) => `http://localhost/api/admin/financial/bank/transactions/${id}`
const get = (id = ID) => GET(new NextRequest(url(id)), ctx(id))
const patch = (body: unknown, id = ID) => PATCH(new NextRequest(url(id), { method: 'PATCH', body: typeof body === 'string' ? body : JSON.stringify(body) }), ctx(id))

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1' } as any)
})

describe('GET /api/admin/financial/bank/transactions/[id]', () => {
  it.each([[401], [403]])('passes through the %i from requireAdminScope', async (status) => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }) as any)
    expect((await get()).status).toBe(status)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'financial:read')
    expect(getTransaction).not.toHaveBeenCalled()
  })

  it('404s an id that is not a uuid without a lookup', async () => {
    expect((await get('t1')).status).toBe(404)
    expect(getTransaction).not.toHaveBeenCalled()
  })

  it('returns the line with its links', async () => {
    vi.mocked(getTransaction).mockResolvedValue({ id: ID, links: [] } as any)
    const res = await get()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ id: ID, links: [] })
    expect(getTransaction).toHaveBeenCalledWith(ID)
  })

  it('404s a line that is gone', async () => {
    vi.mocked(getTransaction).mockResolvedValue(null)
    const res = await get()
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'not_found' })
  })
})

describe('PATCH /api/admin/financial/bank/transactions/[id]', () => {
  it.each([[401], [403]])('passes through the %i from requireAdminScope', async (status) => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }) as any)
    expect((await patch({ ignored: true })).status).toBe(status)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'financial:write')
    expect(updateLine).not.toHaveBeenCalled()
  })

  it('404s an id that is not a uuid', async () => {
    expect((await patch({ ignored: true }, 't1')).status).toBe(404)
    expect(updateLine).not.toHaveBeenCalled()
  })

  it.each([
    ['not json', 'invalid_body'],
    [{}, 'invalid_body'],
    [{ ignored: 'yes' }, 'invalid_body'],
    [{ note: 5 }, 'invalid_body'],
    [{ category: 5 }, 'category_invalid'],
  ])('400s %j with %s', async (body, error) => {
    const res = await patch(body)
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error })
    expect(updateLine).not.toHaveBeenCalled()
  })

  it('sets a category for the admin and returns the fresh line', async () => {
    vi.mocked(updateLine).mockResolvedValue({ ok: true })
    vi.mocked(getTransaction).mockResolvedValue({ id: ID, category: 'bank_charges' } as any)
    const res = await patch({ category: 'bank_charges' })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ id: ID, category: 'bank_charges' })
    expect(updateLine).toHaveBeenCalledWith(ID, { category: 'bank_charges' }, 'a1')
    expect(getTransaction).toHaveBeenCalledWith(ID)
  })

  it('passes ignored, a cleared category and a note together', async () => {
    vi.mocked(updateLine).mockResolvedValue({ ok: true })
    vi.mocked(getTransaction).mockResolvedValue({ id: ID } as any)
    await patch({ ignored: true, category: '', note: null })
    expect(updateLine).toHaveBeenCalledWith(ID, { ignored: true, category: null, note: null }, 'a1')
  })

  it.each([['has_links', 409], ['not_found', 404], ['category_invalid', 400]])('maps %s from updateLine to %i', async (error, status) => {
    vi.mocked(updateLine).mockResolvedValue({ ok: false, error } as any)
    const res = await patch({ ignored: true })
    expect(res.status).toBe(status)
    expect(await res.json()).toEqual({ error })
    expect(getTransaction).not.toHaveBeenCalled()
  })
})
