import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/plan-gate', () => ({ currentTenantPlanGate: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn(), getClient: vi.fn(), withTransaction: vi.fn() }))
vi.mock('@/lib/integrations/resolve', () => ({ IntegrationNotConnectedError: class IntegrationNotConnectedError extends Error {} }))
vi.mock('@/lib/admin/json-drafts', () => ({ finishJsonDraft: vi.fn() }))
vi.mock('@/lib/meta-ads/campaigns', () => ({ createMetaCampaign: vi.fn(), loadWizardBootstrap: vi.fn() }))

import { GET, POST } from '@admin/app/api/(admin)/admin/meta-ads/campaigns/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { currentTenantPlanGate } from '@/lib/auth/plan-gate'
import { withTransaction } from '@/lib/shared/db'
import { IntegrationNotConnectedError } from '@/lib/integrations/resolve'
import { finishJsonDraft } from '@/lib/admin/json-drafts'
import { createMetaCampaign, loadWizardBootstrap } from '@/lib/meta-ads/campaigns'

const ADMIN = { adminId: 'a1', email: 'a@x.in', role: 'administrator', scopes: [] }
const deny = (status: number) => vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'denied' }, { status }) as any)
const URL = 'http://localhost/api/admin/meta-ads/campaigns'
const DRAFT = '11111111-2222-3333-4444-555555555555'
const SPEC = {
  name: 'Spring sale',
  objective: 'OUTCOME_SALES',
  budget: { level: 'adset', type: 'daily', amount: 500 },
  schedule: { start: null, end: null },
  audience: { locations: [{ type: 'country', key: 'IN', name: 'India' }], ageMin: 18, ageMax: 65 },
  placements: { automatic: true },
  creative: { kind: 'image', imageUrl: 'https://x.in/a.jpg', link: 'https://x.in/p', message: 'Hello', headline: 'Shop', cta: 'SHOP_NOW' },
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.mocked(requireAdminScope).mockResolvedValue(ADMIN as any)
  vi.mocked(currentTenantPlanGate).mockResolvedValue({ allowed: true } as any)
  vi.mocked(withTransaction).mockImplementation(async (fn: any) => fn({ query: vi.fn() }))
})

const post = (body: unknown) => POST(new NextRequest(URL, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }))

describe('GET /api/admin/meta-ads/campaigns', () => {
  it('403 without the meta_ads_campaigns:write scope', async () => {
    deny(403)
    expect((await GET(new NextRequest(URL))).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'meta_ads_campaigns:write')
    expect(loadWizardBootstrap).not.toHaveBeenCalled()
  })

  it('returns what the wizard needs', async () => {
    vi.mocked(loadWizardBootstrap).mockResolvedValue({ currency: 'INR', adAccountId: 'act_1' } as any)
    const res = await GET(new NextRequest(URL))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ currency: 'INR', adAccountId: 'act_1' })
  })

  it('409 when Meta Ads is not connected', async () => {
    vi.mocked(loadWizardBootstrap).mockRejectedValue(new IntegrationNotConnectedError('x', 't1'))
    const res = await GET(new NextRequest(URL))
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: 'Connect Meta Ads first.' })
  })
})

describe('POST /api/admin/meta-ads/campaigns', () => {
  it('401 when not signed in', async () => {
    deny(401)
    expect((await post({ spec: SPEC })).status).toBe(401)
    expect(createMetaCampaign).not.toHaveBeenCalled()
  })

  it('403 when the plan gate refuses', async () => {
    vi.mocked(currentTenantPlanGate).mockResolvedValue({ allowed: false } as any)
    expect((await post({ spec: SPEC })).status).toBe(403)
    expect(createMetaCampaign).not.toHaveBeenCalled()
  })

  it('400 for an unreadable body or a bad spec', async () => {
    expect((await post('nope')).status).toBe(400)
    expect((await post({ spec: { ...SPEC, budget: { level: 'adset', type: 'daily', amount: -1 } } })).status).toBe(400)
    expect(createMetaCampaign).not.toHaveBeenCalled()
  })

  it('previews without touching the draft', async () => {
    vi.mocked(createMetaCampaign).mockResolvedValue({ ok: false, preview: true, problems: [] } as any)
    const res = await post({ spec: SPEC, preview: true, draft_id: DRAFT })
    expect(res.status).toBe(200)
    expect(createMetaCampaign).toHaveBeenCalledWith(expect.objectContaining({ name: 'Spring sale' }), { adminId: 'a1', email: 'a@x.in' }, true)
    expect(finishJsonDraft).not.toHaveBeenCalled()
  })

  it('creates the paused campaign and closes its draft', async () => {
    vi.mocked(createMetaCampaign).mockResolvedValue({ ok: true, preview: false, result: { campaignId: '9' } } as any)
    const res = await post({ spec: SPEC, draft_id: DRAFT })
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ ok: true, result: { campaignId: '9' } })
    expect(finishJsonDraft).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ table: 'mads_campaign_drafts' }), ADMIN, DRAFT)
  })

  it('400 when Meta refuses and keeps the draft', async () => {
    vi.mocked(createMetaCampaign).mockResolvedValue({ ok: false, preview: false, problems: ['Add a Page'] } as any)
    const res = await post({ spec: SPEC, draft_id: DRAFT })
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ problems: ['Add a Page'] })
    expect(finishJsonDraft).not.toHaveBeenCalled()
  })

  it('502 on a Meta server error', async () => {
    vi.mocked(createMetaCampaign).mockRejectedValue(Object.assign(new Error('upstream'), { httpStatus: 500 }))
    expect((await post({ spec: SPEC })).status).toBe(502)
  })
})
