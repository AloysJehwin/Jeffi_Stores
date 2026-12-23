import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn() }))
vi.mock('@/lib/finance/bank-statements', () => ({ listSupportedBanks: vi.fn() }))
// Real normalizeAccountInput, so the test sees what would be saved.
vi.mock('@/lib/finance/bank-reconciliation/accounts', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/finance/bank-reconciliation/accounts')>()),
  listAccounts: vi.fn(),
  createAccount: vi.fn(),
}))

import { GET, POST } from '@admin/app/api/(admin)/admin/financial/bank/accounts/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { listSupportedBanks } from '@/lib/finance/bank-statements'
import { createAccount, listAccounts } from '@/lib/finance/bank-reconciliation/accounts'

const BASE = 'http://localhost/api/admin/financial/bank/accounts'
const post = (body: unknown) => new NextRequest(BASE, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) })

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1' } as any)
})

describe('GET /api/admin/financial/bank/accounts', () => {
  it.each([[401], [403]])('passes through the %i from requireAdminScope', async (status) => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }) as any)
    expect((await GET(new NextRequest(BASE))).status).toBe(status)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'financial:read')
    expect(listAccounts).not.toHaveBeenCalled()
  })

  it('returns the open accounts and the banks that can be read', async () => {
    vi.mocked(listAccounts).mockResolvedValue([{ id: 'acc-1' }] as any)
    vi.mocked(listSupportedBanks).mockReturnValue([{ code: 'tmb' }] as any)
    const res = await GET(new NextRequest(BASE))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ accounts: [{ id: 'acc-1' }], banks: [{ code: 'tmb' }] })
    expect(listAccounts).toHaveBeenCalledWith({ includeArchived: false })
  })

  it('includes archived accounts with ?archived=1', async () => {
    vi.mocked(listAccounts).mockResolvedValue([])
    vi.mocked(listSupportedBanks).mockReturnValue([])
    await GET(new NextRequest(`${BASE}?archived=1`))
    expect(listAccounts).toHaveBeenCalledWith({ includeArchived: true })
  })
})

describe('POST /api/admin/financial/bank/accounts', () => {
  it.each([[401], [403]])('passes through the %i from requireAdminScope', async (status) => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }) as any)
    expect((await POST(post({ bankCode: 'tmb', bankName: 'TMB' }))).status).toBe(status)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'financial:write')
    expect(createAccount).not.toHaveBeenCalled()
  })

  it.each([['not json'], ['[]']])('400s a body that is not a JSON object (%s)', async (body) => {
    const res = await POST(post(body))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'invalid_body' })
    expect(createAccount).not.toHaveBeenCalled()
  })

  it('400s an opening balance that is not a number', async () => {
    const res = await POST(post({ bankCode: 'tmb', bankName: 'TMB', openingBalance: 'abc' }))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'amount_invalid' })
    expect(createAccount).not.toHaveBeenCalled()
  })

  it('400s with the failed check when the bank is missing', async () => {
    const res = await POST(post({ nickname: 'Main' }))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'bank_required' })
    expect(createAccount).not.toHaveBeenCalled()
  })

  it('keeps only the last four digits of a full account number', async () => {
    vi.mocked(createAccount).mockResolvedValue('acc-1')
    await POST(post({ bankCode: 'tmb', bankName: 'TMB', last4: '1234 5678 9012 3456' }))
    expect(createAccount).toHaveBeenCalledWith(expect.objectContaining({ last4: '3456' }), 'a1')
  })

  it('saves the normalized account for the admin and returns 201 with its id', async () => {
    vi.mocked(createAccount).mockResolvedValue('acc-1')
    const res = await POST(post({ bankCode: 'TMB', bankName: 'Tamilnad Mercantile Bank', last4: 'XXXX1234', ifsc: 'tmbl0000123', nickname: ' Main ', openingBalance: '1,250.50', openingBalanceDate: '2026-04-01' }))
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ id: 'acc-1' })
    expect(createAccount).toHaveBeenCalledWith(
      { bankCode: 'tmb', bankName: 'Tamilnad Mercantile Bank', last4: '1234', ifsc: 'TMBL0000123', nickname: 'Main', holder: null, currency: 'INR', openingBalancePaise: 125050, openingBalanceDate: '2026-04-01' },
      'a1'
    )
  })
})
