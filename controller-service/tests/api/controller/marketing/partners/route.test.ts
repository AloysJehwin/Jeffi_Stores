// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/controller-auth/gate', () => ({ requireController: vi.fn() }))
vi.mock('@controller/lib/partners/queries', () => ({ adminPartnersView: vi.fn(async () => ({ applications: [{ id: 'a1' }], partners: [] })) }))
vi.mock('@controller/lib/partners/admin', () => ({
  approveApplication: vi.fn(async () => ({ ok: true, partnerId: 'p1', emailed: true })),
  rejectApplication: vi.fn(async () => ({ ok: true })),
  recordPayout: vi.fn(async () => ({ ok: true, payoutId: 'po1', settled: 2, coveredPaise: 5000, unallocatedPaise: 0 })),
}))

import { GET } from '@controller/app/api/(controller)/controller/marketing/partners/route'
import { POST as review } from '@controller/app/api/(controller)/controller/marketing/partners/applications/route'
import { POST as payout } from '@controller/app/api/(controller)/controller/marketing/partners/payouts/route'
import { requireController } from '@/lib/controller-auth/gate'
import { approveApplication, recordPayout, rejectApplication } from '@controller/lib/partners/admin'

const ID = '11111111-1111-4111-8111-111111111111'
const req = (path: string, method: string, body?: unknown) =>
  new NextRequest(`http://localhost/api/controller/marketing/partners${path}`, { method, ...(body !== undefined ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) })

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireController).mockResolvedValue({ userId: 'u1', email: 'staff@jeffi.in' } as any)
})

describe('marketing/partners', () => {
  it('reads under marketing:read; both writes need marketing:write', async () => {
    expect((await (await GET(req('', 'GET'))).json()).applications).toHaveLength(1)
    expect(requireController).toHaveBeenLastCalledWith(expect.anything(), 'marketing:read')
    vi.mocked(requireController).mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await review(req('/applications', 'POST', { id: ID, action: 'approve' }))).status).toBe(403)
    expect(requireController).toHaveBeenLastCalledWith(expect.anything(), 'marketing:write')
    expect((await payout(req('/payouts', 'POST', { partnerId: ID, amountInr: 10, reference: 'r' }))).status).toBe(403)
    expect(approveApplication).not.toHaveBeenCalled()
    expect(recordPayout).not.toHaveBeenCalled()
  })

  it('approves or rejects with the reviewer email, and refuses a bad body', async () => {
    expect((await review(req('/applications', 'POST', { id: ID, action: 'approve' }))).status).toBe(200)
    expect(approveApplication).toHaveBeenCalledWith(ID, 'staff@jeffi.in')
    await review(req('/applications', 'POST', { id: ID, action: 'reject' }))
    expect(rejectApplication).toHaveBeenCalledWith(ID, 'staff@jeffi.in')
    expect((await review(req('/applications', 'POST', { id: 'x', action: 'approve' }))).status).toBe(400)
    expect((await review(req('/applications', 'POST', { id: ID, action: 'delete' }))).status).toBe(400)
  })

  it('records a payout in paise and validates the amount and reference', async () => {
    expect((await payout(req('/payouts', 'POST', { partnerId: ID, amountInr: 50.5, reference: ' UTR1 ', note: ' hi ' }))).status).toBe(200)
    expect(recordPayout).toHaveBeenCalledWith({ partnerId: ID, amountPaise: 5050, reference: 'UTR1', note: 'hi', paidBy: 'staff@jeffi.in' })
    expect((await payout(req('/payouts', 'POST', { partnerId: ID, amountInr: 0, reference: 'r' }))).status).toBe(400)
    expect((await payout(req('/payouts', 'POST', { partnerId: ID, amountInr: 5, reference: ' ' }))).status).toBe(400)
    expect((await payout(req('/payouts', 'POST', { partnerId: 'x', amountInr: 5, reference: 'r' }))).status).toBe(400)
    vi.mocked(recordPayout).mockResolvedValueOnce({ ok: false, error: 'The amount is more than the outstanding commission', status: 400 })
    expect((await payout(req('/payouts', 'POST', { partnerId: ID, amountInr: 5, reference: 'r' }))).status).toBe(400)
  })
})
