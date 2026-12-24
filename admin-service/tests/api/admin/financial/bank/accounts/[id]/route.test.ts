import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn() }))
// Real normalizeAccountInput, so the test sees what would be saved.
vi.mock('@/lib/finance/bank-reconciliation/accounts', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/finance/bank-reconciliation/accounts')>()),
  removeAccount: vi.fn(),
  setArchived: vi.fn(),
  updateAccount: vi.fn(),
}))

import { DELETE, PATCH } from '@admin/app/api/(admin)/admin/financial/bank/accounts/[id]/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { removeAccount, setArchived, updateAccount } from '@/lib/finance/bank-reconciliation/accounts'

const ID = '11111111-1111-4111-8111-111111111111'
const ctx = (id = ID) => ({ params: Promise.resolve({ id }) })
const url = (id = ID) => `http://localhost/api/admin/financial/bank/accounts/${id}`
const patch = (body: unknown, id = ID) => PATCH(new NextRequest(url(id), { method: 'PATCH', body: typeof body === 'string' ? body : JSON.stringify(body) }), ctx(id))
const del = (id = ID) => DELETE(new NextRequest(url(id), { method: 'DELETE' }), ctx(id))

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1' } as any)
})

describe('PATCH /api/admin/financial/bank/accounts/[id]', () => {
  it.each([[401], [403]])('passes through the %i from requireAdminScope', async (status) => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }) as any)
    expect((await patch({ archived: true })).status).toBe(status)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'financial:write')
    expect(setArchived).not.toHaveBeenCalled()
  })

  it('404s an id that is not a uuid', async () => {
    const res = await patch({ archived: true }, 'acc-1')
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'not_found' })
    expect(setArchived).not.toHaveBeenCalled()
  })

  it('400s a body that is not a JSON object', async () => {
    const res = await patch('nope')
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'invalid_body' })
  })

  it.each([[true], [false]])('{ archived: %s } alone archives or restores', async (archived) => {
    vi.mocked(setArchived).mockResolvedValue(true)
    const res = await patch({ archived })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
    expect(setArchived).toHaveBeenCalledWith(ID, archived)
    expect(updateAccount).not.toHaveBeenCalled()
  })

  it('404s archiving an account that is gone', async () => {
    vi.mocked(setArchived).mockResolvedValue(false)
    expect((await patch({ archived: true })).status).toBe(404)
  })

  it('400s a bad opening balance or a missing bank before saving', async () => {
    const bad = await patch({ bankCode: 'hdfc', bankName: 'HDFC Bank', openingBalance: 'abc' })
    expect(bad.status).toBe(400)
    expect(await bad.json()).toEqual({ error: 'amount_invalid' })
    expect(await (await patch({ nickname: 'Main' })).json()).toEqual({ error: 'bank_required' })
    expect(updateAccount).not.toHaveBeenCalled()
  })

  it('saves the normalized edit', async () => {
    vi.mocked(updateAccount).mockResolvedValue(true)
    const res = await patch({ bankCode: 'hdfc', bankName: 'HDFC Bank', last4: '9876', currency: 'inr', openingBalance: 100 })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
    expect(updateAccount).toHaveBeenCalledWith(ID, { bankCode: 'hdfc', bankName: 'HDFC Bank', last4: '9876', ifsc: null, nickname: null, holder: null, currency: 'INR', openingBalancePaise: 10000, openingBalanceDate: null })
  })

  it('404s an edit of an account that is gone', async () => {
    vi.mocked(updateAccount).mockResolvedValue(false)
    expect((await patch({ bankCode: 'hdfc', bankName: 'HDFC Bank' })).status).toBe(404)
  })
})

describe('DELETE /api/admin/financial/bank/accounts/[id]', () => {
  it.each([[401], [403]])('passes through the %i from requireAdminScope', async (status) => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }) as any)
    expect((await del()).status).toBe(status)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'financial:write')
    expect(removeAccount).not.toHaveBeenCalled()
  })

  it('404s an id that is not a uuid', async () => {
    expect((await del('acc-1')).status).toBe(404)
    expect(removeAccount).not.toHaveBeenCalled()
  })

  it.each([['archived'], ['deleted']])('returns { result: %s }', async (result) => {
    vi.mocked(removeAccount).mockResolvedValue(result as any)
    const res = await del()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ result })
    expect(removeAccount).toHaveBeenCalledWith(ID)
  })

  it('404s when nothing was removed', async () => {
    vi.mocked(removeAccount).mockResolvedValue(null)
    const res = await del()
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'not_found' })
  })
})
