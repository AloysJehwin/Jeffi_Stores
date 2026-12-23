import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/finance/bank-reconciliation/transactions', () => ({ acceptSuggestion: vi.fn(), getTransaction: vi.fn(), linkRecords: vi.fn(), unlinkRecord: vi.fn() }))

import { DELETE, POST } from '@admin/app/api/(admin)/admin/financial/bank/transactions/[id]/links/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { acceptSuggestion, getTransaction, linkRecords, unlinkRecord } from '@/lib/finance/bank-reconciliation/transactions'

const ID = '11111111-1111-4111-8111-111111111111'
const MATCH = '22222222-2222-4222-8222-222222222222'
const LINE = { id: ID, links: [] }
const url = (id: string, qs = '') => `http://localhost/api/admin/financial/bank/transactions/${id}/links${qs}`
const post = (body: unknown, id = ID) => POST(new NextRequest(url(id), { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }), { params: Promise.resolve({ id }) })
const del = (qs: string, id = ID) => DELETE(new NextRequest(url(id, qs), { method: 'DELETE' }), { params: Promise.resolve({ id }) })

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1' } as any)
  vi.mocked(getTransaction).mockResolvedValue(LINE as any)
})

describe('POST /api/admin/financial/bank/transactions/[id]/links', () => {
  it.each([[401], [403]])('passes through the %i from requireAdminScope', async (status) => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }) as any)
    expect((await post({ accept: true })).status).toBe(status)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'financial:write')
    expect(acceptSuggestion).not.toHaveBeenCalled()
  })

  it('404s an id that is not a uuid', async () => {
    expect((await post({ accept: true }, 't1')).status).toBe(404)
    expect(acceptSuggestion).not.toHaveBeenCalled()
  })

  it('takes the stored suggestion with { accept: true }', async () => {
    vi.mocked(acceptSuggestion).mockResolvedValue({ ok: true })
    const res = await post({ accept: true })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(LINE)
    expect(acceptSuggestion).toHaveBeenCalledWith(ID, 'a1')
    expect(linkRecords).not.toHaveBeenCalled()
  })

  it('links the records given, with no amount as null', async () => {
    vi.mocked(linkRecords).mockResolvedValue({ ok: true })
    const res = await post({ records: [{ type: 'order', id: 'o1' }] })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(LINE)
    expect(linkRecords).toHaveBeenCalledWith(ID, [{ type: 'order', id: 'o1', amountPaise: null }], 'a1', null)
  })

  it('passes a part amount and the trimmed note', async () => {
    vi.mocked(linkRecords).mockResolvedValue({ ok: true })
    await post({ records: [{ type: 'expense', id: 'e1', amountPaise: 5000 }], note: '  paid in two parts ' })
    expect(linkRecords).toHaveBeenCalledWith(ID, [{ type: 'expense', id: 'e1', amountPaise: 5000 }], 'a1', 'paid in two parts')
  })

  it.each([
    ['a body that is not JSON', 'not json'],
    ['no records', {}],
    ['accept that is not true', { accept: 'yes' }],
    ['an empty list', { records: [] }],
    ['an unknown type', { records: [{ type: 'invoice', id: 'x1' }] }],
    ['an empty id', { records: [{ type: 'order', id: '' }] }],
    ['a zero amount', { records: [{ type: 'order', id: 'o1', amountPaise: 0 }] }],
    ['a fractional amount', { records: [{ type: 'order', id: 'o1', amountPaise: 1.5 }] }],
    ['more than 200 records', { records: Array.from({ length: 201 }, (_, i) => ({ type: 'order', id: `o${i}` })) }],
  ])('400s %s', async (_label, body) => {
    const res = await post(body)
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'invalid_body' })
    expect(linkRecords).not.toHaveBeenCalled()
  })

  it.each([['record_overlinked', 409], ['line_closed', 409], ['record_not_found', 404], ['direction_mismatch', 400]])('maps %s from linkRecords to %i', async (error, status) => {
    vi.mocked(linkRecords).mockResolvedValue({ ok: false, error } as any)
    const res = await post({ records: [{ type: 'order', id: 'o1' }] })
    expect(res.status).toBe(status)
    expect(await res.json()).toEqual({ error })
    expect(getTransaction).not.toHaveBeenCalled()
  })

  it('maps a failed accept the same way', async () => {
    vi.mocked(acceptSuggestion).mockResolvedValue({ ok: false, error: 'record_not_found' } as any)
    expect((await post({ accept: true })).status).toBe(404)
  })
})

describe('DELETE /api/admin/financial/bank/transactions/[id]/links', () => {
  it.each([[401], [403]])('passes through the %i from requireAdminScope', async (status) => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }) as any)
    expect((await del(`?matchId=${MATCH}`)).status).toBe(status)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'financial:write')
    expect(unlinkRecord).not.toHaveBeenCalled()
  })

  it.each([['no matchId', '', ID], ['a matchId that is not a uuid', '?matchId=m1', ID], ['a line id that is not a uuid', `?matchId=${MATCH}`, 't1']])('404s %s', async (_label, qs, id) => {
    const res = await del(qs, id)
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'not_found' })
    expect(unlinkRecord).not.toHaveBeenCalled()
  })

  it('removes the link and returns the fresh line', async () => {
    vi.mocked(unlinkRecord).mockResolvedValue(true)
    const res = await del(`?matchId=${MATCH}`)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(LINE)
    expect(unlinkRecord).toHaveBeenCalledWith(ID, MATCH)
  })

  it('404s a link that is not on the line', async () => {
    vi.mocked(unlinkRecord).mockResolvedValue(false)
    expect((await del(`?matchId=${MATCH}`)).status).toBe(404)
  })
})
