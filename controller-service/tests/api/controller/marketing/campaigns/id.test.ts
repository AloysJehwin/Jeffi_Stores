import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/controller-auth/gate', () => ({ requireController: vi.fn() }))
vi.mock('@controller/lib/outreach/import', () => ({ ImportError: class ImportError extends Error { constructor(m: string, public status = 400) { super(m) } } }))
vi.mock('@controller/lib/ecom-campaigns/segments', () => ({ RuleError: class RuleError extends Error {} }))
vi.mock('@controller/lib/ecom-campaigns/campaigns', () => ({
  CampaignError: class CampaignError extends Error { constructor(m: string, public status = 400) { super(m) } },
  CAMPAIGN_ACTIONS: ['schedule', 'send_now', 'pause', 'resume', 'cancel', 'duplicate'],
  getCampaign: vi.fn(), updateCampaign: vi.fn(), deleteCampaign: vi.fn(), applyAction: vi.fn(), cleanCampaign: vi.fn((b: unknown) => b),
}))
vi.mock('@controller/lib/ecom-campaigns/engine', () => ({ readiness: vi.fn(), testSend: vi.fn(), dryRun: vi.fn() }))
vi.mock('@controller/lib/ecom-campaigns/insights', () => ({ listRecipients: vi.fn(), campaignInsights: vi.fn() }))

import { GET, PATCH, DELETE } from '@controller/app/api/(controller)/controller/marketing/campaigns/[id]/route'
import { POST as ACTION } from '@controller/app/api/(controller)/controller/marketing/campaigns/[id]/action/route'
import { POST as TEST } from '@controller/app/api/(controller)/controller/marketing/campaigns/[id]/test/route'
import { GET as DRY_RUN } from '@controller/app/api/(controller)/controller/marketing/campaigns/[id]/dry-run/route'
import { GET as RECIPIENTS } from '@controller/app/api/(controller)/controller/marketing/campaigns/[id]/recipients/route'
import { GET as INSIGHTS } from '@controller/app/api/(controller)/controller/marketing/campaigns/[id]/insights/route'
import { requireController } from '@/lib/controller-auth/gate'
import { applyAction, deleteCampaign, getCampaign, updateCampaign } from '@controller/lib/ecom-campaigns/campaigns'
import { dryRun, readiness, testSend } from '@controller/lib/ecom-campaigns/engine'
import { campaignInsights, listRecipients } from '@controller/lib/ecom-campaigns/insights'

const ID = '11111111-1111-4111-8111-111111111111'
const ctx = { params: Promise.resolve({ id: ID }) }
const req = (path = '', method = 'GET', body?: unknown) =>
  new NextRequest(`http://localhost/api/controller/marketing/campaigns/${ID}${path}`, { method, ...(body !== undefined ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) })
const deny = () => vi.mocked(requireController).mockResolvedValue(NextResponse.json({ error: 'x' }, { status: 403 }))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireController).mockResolvedValue({ userId: 'a1', role: 'manager' } as any)
})

describe('campaigns/[id]', () => {
  it('GET is gated on marketing:read', async () => {
    deny()
    expect((await GET(req(), ctx)).status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'marketing:read')
    expect(getCampaign).not.toHaveBeenCalled()
  })

  it('GET returns the campaign with its readiness', async () => {
    vi.mocked(getCampaign).mockResolvedValue({ id: ID } as any)
    vi.mocked(readiness).mockResolvedValue({ problems: ['p'], blocked: true, extra: 1 } as any)
    expect(await (await GET(req(), ctx)).json()).toEqual({ campaign: { id: ID }, readiness: { problems: ['p'], blocked: true } })
  })

  it('GET 404s for a missing campaign', async () => {
    vi.mocked(getCampaign).mockResolvedValue(null as any)
    expect((await GET(req(), ctx)).status).toBe(404)
  })

  it('PATCH is gated on marketing:write', async () => {
    deny()
    expect((await PATCH(req('', 'PATCH', {}), ctx)).status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'marketing:write')
    expect(updateCampaign).not.toHaveBeenCalled()
  })

  it('PATCH updates and returns the campaign', async () => {
    vi.mocked(getCampaign).mockResolvedValue({ id: ID } as any)
    vi.mocked(updateCampaign).mockResolvedValue({ id: ID, name: 'n' } as any)
    expect(await (await PATCH(req('', 'PATCH', { name: 'n' }), ctx)).json()).toEqual({ campaign: { id: ID, name: 'n' } })
  })

  it('PATCH 409s when the campaign cannot be edited', async () => {
    vi.mocked(getCampaign).mockResolvedValue({ id: ID } as any)
    vi.mocked(updateCampaign).mockResolvedValue(null as any)
    expect((await PATCH(req('', 'PATCH', {}), ctx)).status).toBe(409)
  })

  it('DELETE is gated on marketing:write', async () => {
    deny()
    expect((await DELETE(req('', 'DELETE'), ctx)).status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'marketing:write')
    expect(deleteCampaign).not.toHaveBeenCalled()
  })

  it('DELETE succeeds, or 409s while sending', async () => {
    vi.mocked(deleteCampaign).mockResolvedValueOnce(true).mockResolvedValueOnce(false)
    expect(await (await DELETE(req('', 'DELETE'), ctx)).json()).toEqual({ ok: true })
    expect((await DELETE(req('', 'DELETE'), ctx)).status).toBe(409)
  })
})

describe('campaigns/[id]/action', () => {
  it('is gated on marketing:write', async () => {
    deny()
    expect((await ACTION(req('/action', 'POST', { action: 'pause' }), ctx)).status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'marketing:write')
    expect(applyAction).not.toHaveBeenCalled()
  })

  it('400s on an unknown action', async () => {
    expect((await ACTION(req('/action', 'POST', { action: 'explode' }), ctx)).status).toBe(400)
  })

  it('422s with the problems when scheduling is not ready', async () => {
    vi.mocked(getCampaign).mockResolvedValue({ id: ID } as any)
    vi.mocked(readiness).mockResolvedValue({ problems: ['No segment', 'No steps'], blocked: true } as any)
    const res = await ACTION(req('/action', 'POST', { action: 'schedule' }), ctx)
    expect(res.status).toBe(422)
    expect(await res.json()).toEqual({ error: 'No segment', problems: ['No segment', 'No steps'] })
    expect(applyAction).not.toHaveBeenCalled()
  })

  it('applies pause without a readiness check', async () => {
    vi.mocked(getCampaign).mockResolvedValue({ id: ID } as any)
    vi.mocked(applyAction).mockResolvedValue({ id: ID, status: 'paused' } as any)
    const res = await ACTION(req('/action', 'POST', { action: 'pause' }), ctx)
    expect(await res.json()).toEqual({ campaign: { id: ID, status: 'paused' } })
    expect(readiness).not.toHaveBeenCalled()
    expect(applyAction).toHaveBeenCalledWith(ID, 'pause', 'a1')
  })
})

describe('campaigns/[id]/test', () => {
  it('is gated on marketing:write', async () => {
    deny()
    expect((await TEST(req('/test', 'POST', {}), ctx)).status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'marketing:write')
    expect(testSend).not.toHaveBeenCalled()
  })

  it('sends the step and returns results', async () => {
    vi.mocked(testSend).mockResolvedValue([{ channel: 'email', to: 'a@b.c', status: 'sent' }] as any)
    const res = await TEST(req('/test', 'POST', { step: 1, email: 'a@b.c', phone: 5 }), ctx)
    expect(await res.json()).toEqual({ results: [{ channel: 'email', to: 'a@b.c', status: 'sent' }] })
    expect(testSend).toHaveBeenCalledWith(ID, 1, { email: 'a@b.c', phone: undefined })
  })

  it('400s on an unknown step', async () => {
    vi.mocked(testSend).mockRejectedValue(new Error('Unknown step'))
    expect((await TEST(req('/test', 'POST', { step: 9 }), ctx)).status).toBe(400)
  })
})

describe('campaigns/[id]/dry-run', () => {
  it('is gated on marketing:read', async () => {
    deny()
    expect((await DRY_RUN(req('/dry-run'), ctx)).status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'marketing:read')
    expect(dryRun).not.toHaveBeenCalled()
  })

  it('returns the dry run, 404 when the campaign is gone', async () => {
    vi.mocked(dryRun).mockResolvedValueOnce({ reach: 3 } as any).mockRejectedValueOnce(new Error('not_found'))
    expect(await (await DRY_RUN(req('/dry-run'), ctx)).json()).toEqual({ dryRun: { reach: 3 } })
    expect((await DRY_RUN(req('/dry-run'), ctx)).status).toBe(404)
  })
})

describe('campaigns/[id]/recipients', () => {
  it('is gated on marketing:read', async () => {
    deny()
    expect((await RECIPIENTS(req('/recipients'), ctx)).status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'marketing:read')
    expect(listRecipients).not.toHaveBeenCalled()
  })

  it('passes the filters and paging through', async () => {
    vi.mocked(listRecipients).mockResolvedValue({ rows: [], total: 0 } as any)
    const res = await RECIPIENTS(req('/recipients?status=sent&channel=email&step=2&tests=1&limit=10&offset=5&q=ab'), ctx)
    expect(await res.json()).toEqual({ rows: [], total: 0 })
    expect(listRecipients).toHaveBeenCalledWith(ID, { status: 'sent', channel: 'email', step: 2, q: 'ab', tests: true, limit: 10, offset: 5 })
  })

  it('500s on an unexpected failure', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(listRecipients).mockRejectedValue(new Error('db'))
    expect((await RECIPIENTS(req('/recipients'), ctx)).status).toBe(500)
  })
})

describe('campaigns/[id]/insights', () => {
  it('is gated on marketing:read', async () => {
    deny()
    expect((await INSIGHTS(req('/insights'), ctx)).status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'marketing:read')
    expect(campaignInsights).not.toHaveBeenCalled()
  })

  it('defaults to 30 days', async () => {
    vi.mocked(campaignInsights).mockResolvedValue({ totals: {} } as any)
    expect(await (await INSIGHTS(req('/insights'), ctx)).json()).toEqual({ insights: { totals: {} } })
    expect(campaignInsights).toHaveBeenCalledWith(ID, 30)
    await INSIGHTS(req('/insights?days=7'), ctx)
    expect(campaignInsights).toHaveBeenCalledWith(ID, 7)
  })
})
