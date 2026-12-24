import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/finance/bank-reconciliation/transactions', () => ({ createExpenseFromLine: vi.fn(), getTransaction: vi.fn() }))

import { POST } from '@admin/app/api/(admin)/admin/financial/bank/transactions/[id]/expense/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { createExpenseFromLine, getTransaction } from '@/lib/finance/bank-reconciliation/transactions'

const ID = '11111111-1111-4111-8111-111111111111'
const post = (body: unknown, id = ID) =>
  POST(new NextRequest(`http://localhost/api/admin/financial/bank/transactions/${id}/expense`, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }), { params: Promise.resolve({ id }) })

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1' } as any)
})

describe('POST /api/admin/financial/bank/transactions/[id]/expense', () => {
  it.each([[401], [403]])('passes through the %i from requireAdminScope', async (status) => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }) as any)
    expect((await post({ supplierName: 'Acme' })).status).toBe(status)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'financial:write')
    expect(createExpenseFromLine).not.toHaveBeenCalled()
  })

  it('404s an id that is not a uuid', async () => {
    expect((await post({ supplierName: 'Acme' }, 't1')).status).toBe(404)
    expect(createExpenseFromLine).not.toHaveBeenCalled()
  })

  it('400s a body that is not a JSON object', async () => {
    const res = await post('nope')
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'invalid_body' })
    expect(createExpenseFromLine).not.toHaveBeenCalled()
  })

  it('400s a tax that is not a number', async () => {
    const res = await post({ supplierName: 'Acme', tax: 'x' })
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'tax_invalid' })
    expect(createExpenseFromLine).not.toHaveBeenCalled()
  })

  it('records the expense for the admin and returns 201 with the line', async () => {
    vi.mocked(createExpenseFromLine).mockResolvedValue({ ok: true, expenseId: 'e1', expenseNumber: 'EXP-0001' })
    vi.mocked(getTransaction).mockResolvedValue({ id: ID, status: 'matched' } as any)
    const res = await post({ supplierName: 'Acme', tax: '18' })
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ expenseId: 'e1', expenseNumber: 'EXP-0001', line: { id: ID, status: 'matched' } })
    expect(createExpenseFromLine).toHaveBeenCalledWith(ID, { supplierName: 'Acme', description: null, gstin: null, taxPaise: 1800, notes: null }, 'a1')
    expect(getTransaction).toHaveBeenCalledWith(ID)
  })

  it('trims the optional fields and sends no tax as 0', async () => {
    vi.mocked(createExpenseFromLine).mockResolvedValue({ ok: true, expenseId: 'e2', expenseNumber: 'EXP-0002' })
    await post({ supplierName: ' Acme ', description: 'Courier', gstin: '33AAAAA0000A1Z5', notes: ' Nov ' })
    expect(createExpenseFromLine).toHaveBeenCalledWith(ID, { supplierName: 'Acme', description: 'Courier', gstin: '33AAAAA0000A1Z5', taxPaise: 0, notes: 'Nov' }, 'a1')
  })

  it('leaves a missing supplier to createExpenseFromLine and 400s its supplier_required', async () => {
    vi.mocked(createExpenseFromLine).mockResolvedValue({ ok: false, error: 'supplier_required' })
    const res = await post({ tax: '18' })
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'supplier_required' })
    expect(createExpenseFromLine).toHaveBeenCalledWith(ID, expect.objectContaining({ supplierName: '' }), 'a1')
    expect(getTransaction).not.toHaveBeenCalled()
  })

  it.each([['line_closed', 409], ['not_found', 404], ['not_debit', 400]])('maps %s to %i', async (error, status) => {
    vi.mocked(createExpenseFromLine).mockResolvedValue({ ok: false, error } as any)
    const res = await post({ supplierName: 'Acme' })
    expect(res.status).toBe(status)
    expect(await res.json()).toEqual({ error })
  })
})
