import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/support/http', () => ({ adminChat: vi.fn() }))
vi.mock('@/lib/support/wa-ai/insights', () => ({ getInsight: vi.fn(), updateInsight: vi.fn() }))
vi.mock('@/lib/payments/upi/settle', () => {
  class UpiConfirmError extends Error {
    constructor(message: string, public status = 400) {
      super(message)
    }
  }
  return { UpiConfirmError, confirmUpgUtr: vi.fn() }
})

import { POST } from '@admin/app/api/(admin)/admin/support/sessions/[sessionId]/ai/payment/route'
import { adminChat } from '@/lib/support/http'
import { getInsight, updateInsight } from '@/lib/support/wa-ai/insights'
import { UpiConfirmError, confirmUpgUtr } from '@/lib/payments/upi/settle'

const ctx = { params: Promise.resolve({ sessionId: 's1' }) }
const ID = '3f2b8f0e-5a41-4c43-9d1b-0a9d3f6b7c10'
const req = (body: unknown) => new NextRequest('http://localhost/api/admin/support/sessions/s1/ai/payment', { method: 'POST', body: JSON.stringify(body) })
const deny = (status: number) => NextResponse.json({ error: 'no' }, { status })
const admin = (scopes: string[]) => ({ adminId: 'a1', role: 'admin', scopes })
const insight = (payment: unknown, sessionId = 's1') => ({ id: ID, sessionId, payment })

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(adminChat).mockResolvedValue({ admin: admin(['financial:write']), session: { id: 's1' } } as any)
  vi.mocked(getInsight).mockResolvedValue(insight({ utr: '123456789012', intent: { id: 'pi1', status: 'active' } }) as any)
  vi.mocked(confirmUpgUtr).mockResolvedValue({ status: 'awaiting_approval' } as any)
})

describe('POST /api/admin/support/sessions/[sessionId]/ai/payment', () => {
  it('rejects unauthenticated and missing customers:write', async () => {
    vi.mocked(adminChat).mockResolvedValueOnce(deny(401))
    expect((await POST(req({ insightId: ID }), ctx)).status).toBe(401)
    vi.mocked(adminChat).mockResolvedValueOnce(deny(403))
    expect((await POST(req({ insightId: ID }), ctx)).status).toBe(403)
    expect(adminChat).toHaveBeenCalledWith(expect.anything(), 's1', 'customers:write')
    expect(confirmUpgUtr).not.toHaveBeenCalled()
  })

  it('needs financial:write too', async () => {
    vi.mocked(adminChat).mockResolvedValue({ admin: admin([]), session: { id: 's1' } } as any)
    expect((await POST(req({ insightId: ID }), ctx)).status).toBe(403)
    expect(confirmUpgUtr).not.toHaveBeenCalled()
  })

  it('rejects a body without an insight id', async () => {
    expect((await POST(req({ insightId: 'x' }), ctx)).status).toBe(400)
  })

  it('404s an unknown insight or one from another chat', async () => {
    vi.mocked(getInsight).mockResolvedValueOnce(null as any)
    expect((await POST(req({ insightId: ID }), ctx)).status).toBe(404)
    vi.mocked(getInsight).mockResolvedValueOnce(insight({ utr: '1' }, 's2') as any)
    expect((await POST(req({ insightId: ID }), ctx)).status).toBe(404)
  })

  it('400s without a UTR and 404s without an open payment', async () => {
    vi.mocked(getInsight).mockResolvedValueOnce(insight({ utr: null, intent: { id: 'pi1' } }) as any)
    expect((await POST(req({ insightId: ID }), ctx)).status).toBe(400)
    vi.mocked(getInsight).mockResolvedValueOnce(insight({ utr: '123456789012', intent: null }) as any)
    expect((await POST(req({ insightId: ID }), ctx)).status).toBe(404)
    expect(confirmUpgUtr).not.toHaveBeenCalled()
  })

  it('puts the UTR on the payment and records the new status', async () => {
    const res = await POST(req({ insightId: ID }), ctx)
    expect(await res.json()).toEqual({ status: 'awaiting_approval' })
    expect(confirmUpgUtr).toHaveBeenCalledWith('pi1', '123456789012')
    expect(updateInsight).toHaveBeenCalledWith(ID, { payment: { utr: '123456789012', intent: { id: 'pi1', status: 'awaiting_approval' } } })
  })

  it('maps a UPI error to its status, rewording a still-open payment', async () => {
    vi.mocked(confirmUpgUtr).mockRejectedValueOnce(new UpiConfirmError('UTR already used', 409))
    const res = await POST(req({ insightId: ID }), ctx)
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: 'UTR already used' })
    vi.mocked(confirmUpgUtr).mockRejectedValueOnce(new UpiConfirmError('This payment is pending', 409))
    const open = await POST(req({ insightId: ID }), ctx)
    expect(open.status).toBe(409)
    expect((await open.json()).error).toMatch(/still open/)
  })

  it('reports any other failure with 500', async () => {
    vi.mocked(confirmUpgUtr).mockRejectedValue(new Error('db'))
    expect((await POST(req({ insightId: ID }), ctx)).status).toBe(500)
  })
})
