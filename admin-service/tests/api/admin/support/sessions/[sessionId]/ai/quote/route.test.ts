import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/support/http', () => ({ adminChat: vi.fn() }))
vi.mock('@/lib/support/wa-ai/insights', () => ({ getInsight: vi.fn() }))
vi.mock('@/lib/support/wa-ai/quote-draft', () => {
  class QuoteDraftError extends Error {
    constructor(message: string, public status = 400) {
      super(message)
    }
  }
  return { QuoteDraftError, draftQuotation: vi.fn() }
})

import { POST } from '@admin/app/api/(admin)/admin/support/sessions/[sessionId]/ai/quote/route'
import { adminChat } from '@/lib/support/http'
import { getInsight } from '@/lib/support/wa-ai/insights'
import { QuoteDraftError, draftQuotation } from '@/lib/support/wa-ai/quote-draft'

const ctx = { params: Promise.resolve({ sessionId: 's1' }) }
const ID = '3f2b8f0e-5a41-4c43-9d1b-0a9d3f6b7c10'
const PID = '9a1c2d3e-5a41-4c43-9d1b-0a9d3f6b7c11'
const req = (body: unknown) => new NextRequest('http://localhost/api/admin/support/sessions/s1/ai/quote', { method: 'POST', body: JSON.stringify(body) })
const deny = (status: number) => NextResponse.json({ error: 'no' }, { status })
const admin = (scopes: string[]) => ({ adminId: 'a1', role: 'admin', scopes })
const session = { id: 's1' }
const me = { adminId: 'a1', role: 'admin', scopes: ['quotations:write'] }

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(adminChat).mockResolvedValue({ admin: admin(['quotations:write']), session } as any)
  vi.mocked(draftQuotation).mockResolvedValue({ quotationId: 'q1' } as any)
})

describe('POST /api/admin/support/sessions/[sessionId]/ai/quote', () => {
  it('rejects unauthenticated and missing customers:write', async () => {
    vi.mocked(adminChat).mockResolvedValueOnce(deny(401))
    expect((await POST(req({}), ctx)).status).toBe(401)
    vi.mocked(adminChat).mockResolvedValueOnce(deny(403))
    expect((await POST(req({}), ctx)).status).toBe(403)
    expect(adminChat).toHaveBeenCalledWith(expect.anything(), 's1', 'customers:write')
    expect(draftQuotation).not.toHaveBeenCalled()
  })

  it('needs quotations:write too', async () => {
    vi.mocked(adminChat).mockResolvedValue({ admin: admin([]), session } as any)
    expect((await POST(req({ items: [{ productId: PID, qty: 1 }] }), ctx)).status).toBe(403)
    expect(draftQuotation).not.toHaveBeenCalled()
  })

  it('rejects invalid items', async () => {
    expect((await POST(req({ items: [] }), ctx)).status).toBe(400)
    expect((await POST(req({ items: [{ productId: 'x', qty: 1 }] }), ctx)).status).toBe(400)
    expect((await POST(req({ items: [{ productId: PID, qty: 0 }] }), ctx)).status).toBe(400)
  })

  it('400s when there is nothing to quote', async () => {
    expect((await POST(req({}), ctx)).status).toBe(400)
    vi.mocked(getInsight).mockResolvedValue({ id: ID, sessionId: 's1', items: [{ matches: [], qty: 2 }] } as any)
    expect((await POST(req({ insightId: ID }), ctx)).status).toBe(400)
    expect(draftQuotation).not.toHaveBeenCalled()
  })

  it('404s an unknown insight or one from another chat', async () => {
    vi.mocked(getInsight).mockResolvedValueOnce(null as any)
    expect((await POST(req({ insightId: ID }), ctx)).status).toBe(404)
    vi.mocked(getInsight).mockResolvedValueOnce({ id: ID, sessionId: 's2', items: [] } as any)
    expect((await POST(req({ insightId: ID }), ctx)).status).toBe(404)
  })

  it('drafts from the given items', async () => {
    const res = await POST(req({ items: [{ productId: PID, qty: 3 }] }), ctx)
    expect(await res.json()).toEqual({ quotationId: 'q1' })
    expect(draftQuotation).toHaveBeenCalledWith({ session, admin: me, items: [{ productId: PID, variantId: null, qty: 3 }], insightId: null })
  })

  it("drafts from the insight's best matches, defaulting the quantity to 1", async () => {
    vi.mocked(getInsight).mockResolvedValue({
      id: ID,
      sessionId: 's1',
      items: [{ matches: [{ productId: PID, variantId: 'v1' }], qty: 4 }, { matches: [{ productId: PID, variantId: null }], qty: null }, { matches: [], qty: 2 }],
    } as any)
    await POST(req({ insightId: ID }), ctx)
    expect(draftQuotation).toHaveBeenCalledWith({
      session,
      admin: me,
      items: [{ productId: PID, variantId: 'v1', qty: 4 }, { productId: PID, variantId: null, qty: 1 }],
      insightId: ID,
    })
  })

  it('maps a draft error to its status and anything else to 500', async () => {
    vi.mocked(draftQuotation).mockRejectedValueOnce(new QuoteDraftError('Out of stock', 422))
    const res = await POST(req({ items: [{ productId: PID, qty: 1 }] }), ctx)
    expect(res.status).toBe(422)
    expect(await res.json()).toEqual({ error: 'Out of stock' })
    vi.mocked(draftQuotation).mockRejectedValueOnce(new Error('db'))
    expect((await POST(req({ items: [{ productId: PID, qty: 1 }] }), ctx)).status).toBe(500)
  })
})
