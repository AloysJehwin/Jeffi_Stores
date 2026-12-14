import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/plan-gate', () => ({ currentTenantPlanGate: vi.fn() }))
vi.mock('@/lib/auth/ai-scope', () => ({ aiDenial: vi.fn() }))
vi.mock('@/lib/shared/ai-client', () => ({ AiClientError: class AiClientError extends Error {} }))
vi.mock('@/lib/meta-ads/ad-copy', () => ({ writeMetaAdCopy: vi.fn() }))

import { POST } from '@admin/app/api/(admin)/admin/meta-ads/campaigns/ai-copy/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { currentTenantPlanGate } from '@/lib/auth/plan-gate'
import { aiDenial } from '@/lib/auth/ai-scope'
import { AiClientError } from '@/lib/shared/ai-client'
import { writeMetaAdCopy } from '@/lib/meta-ads/ad-copy'

const ADMIN = { adminId: 'a1', email: 'a@x.in', role: 'administrator', scopes: [] }
const post = (body: unknown) =>
  POST(new NextRequest('http://localhost/api/admin/meta-ads/campaigns/ai-copy', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }))
const COPY = { primaryTexts: ['a'], headlines: ['b'], descriptions: [], dropped: 0 }

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue(ADMIN as any)
  vi.mocked(currentTenantPlanGate).mockResolvedValue({ allowed: true } as any)
  vi.mocked(aiDenial).mockReturnValue(null as any)
})

describe('POST /api/admin/meta-ads/campaigns/ai-copy', () => {
  it('403 without the meta_ads_campaigns:write scope', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'denied' }, { status: 403 }) as any)
    expect((await post({})).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'meta_ads_campaigns:write')
    expect(writeMetaAdCopy).not.toHaveBeenCalled()
  })

  it('403 when AI is not allowed for this admin', async () => {
    vi.mocked(aiDenial).mockReturnValue('AI is not on your plan.' as any)
    const res = await post({})
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ error: 'AI is not on your plan.' })
    expect(aiDenial).toHaveBeenCalledWith('administrator', [], 'meta_ads_campaigns:write')
  })

  it('400 for a bad context', async () => {
    expect((await post({ context: { objective: 'OUTCOME_LEADS' } })).status).toBe(400)
    expect(writeMetaAdCopy).not.toHaveBeenCalled()
  })

  it('writes copy with the defaults filled in', async () => {
    vi.mocked(writeMetaAdCopy).mockResolvedValue(COPY)
    const res = await post({ context: { productNames: ['Drill'] } })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(COPY)
    expect(writeMetaAdCopy).toHaveBeenCalledWith({ productNames: ['Drill'], link: null, objective: 'OUTCOME_SALES', notes: null, facts: [] })
  })

  it('502 when the AI service fails', async () => {
    vi.mocked(writeMetaAdCopy).mockRejectedValueOnce(new AiClientError('down', 'gateway'))
    const res = await post({})
    expect(res.status).toBe(502)
    expect((await res.json()).error).toContain('not reachable')
  })
})
