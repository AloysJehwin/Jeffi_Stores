import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const store = vi.hoisted(() => ({ isIndia: true, sold: false }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: async () => ({ isIndia: store.isIndia }) }))
vi.mock('@/lib/auth/plan-gate', () => ({ currentTenantPlanGate: async () => ({ allowed: store.sold, plan: 'basic', upgradeRequired: 'pro' }) }))
vi.mock('@/lib/payments/bank-transfer/handlers', () => ({ handleBankProofDecide: vi.fn() }))

import { POST } from '@admin/app/api/(admin)/admin/payments/bank-transfer/[proofId]/decide/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { handleBankProofDecide } from '@/lib/payments/bank-transfer/handlers'

const req = () => new NextRequest('http://localhost/api/admin/payments/bank-transfer/p1/decide', { method: 'POST', body: '{"action":"approve"}' })
const ctx = { params: Promise.resolve({ proofId: 'p1' }) }

/** A member who holds these scopes and no other. */
const holding = (...scopes: string[]) =>
  vi.mocked(requireAdminScope).mockImplementation(async (_req, scope) =>
    [scope].flat().some(s => !!s && scopes.includes(s)) ? ({ adminId: 'a1' } as never) : NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  )

describe('POST /api/admin/payments/bank-transfer/[proofId]/decide', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    Object.assign(store, { isIndia: true, sold: false })
  })

  it('needs the write scope', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }))
    expect((await POST(req(), ctx)).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'financial:write')
    expect(handleBankProofDecide).not.toHaveBeenCalled()
  })

  it('passes the proof and the reviewer to the handler', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1' } as never)
    vi.mocked(handleBankProofDecide).mockResolvedValue(NextResponse.json({ success: true, status: 'approved' }))
    expect(await (await POST(req(), ctx)).json()).toEqual({ success: true, status: 'approved' })
    expect(handleBankProofDecide).toHaveBeenCalledWith(expect.anything(), 'p1', { adminId: 'a1' })
  })

  it('lets order staff decide in a store abroad whose plan has no financial scopes', async () => {
    holding('orders:write')
    vi.mocked(handleBankProofDecide).mockResolvedValue(NextResponse.json({ success: true, status: 'approved' }))
    store.isIndia = false
    expect((await POST(req(), ctx)).status).toBe(200)
    expect(handleBankProofDecide).toHaveBeenCalledWith(expect.anything(), 'p1', { adminId: 'a1' })
  })

  it('refuses them in India, where the plan sells the scopes, and without orders:write', async () => {
    holding('orders:write')
    expect((await POST(req(), ctx)).status).toBe(403)
    Object.assign(store, { isIndia: false, sold: true })
    expect((await POST(req(), ctx)).status).toBe(403)
    store.sold = false
    holding('orders:read')
    expect((await POST(req(), ctx)).status).toBe(403)
    expect(handleBankProofDecide).not.toHaveBeenCalled()
  })
})
