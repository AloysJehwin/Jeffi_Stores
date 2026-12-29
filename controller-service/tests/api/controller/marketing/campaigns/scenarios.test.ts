import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/controller-auth/gate', () => ({ requireController: vi.fn() }))
vi.mock('@controller/lib/outreach/import', () => ({ ImportError: class ImportError extends Error {} }))
vi.mock('@controller/lib/ecom-campaigns/segments', () => ({ RuleError: class RuleError extends Error {} }))
vi.mock('@controller/lib/ecom-campaigns/campaigns', () => ({ CampaignError: class CampaignError extends Error {} }))
const lib = vi.hoisted(() => ({ listScenarios: vi.fn(), scenarioPeople: vi.fn(), setUpScenario: vi.fn() }))
vi.mock('@controller/lib/ecom-campaigns/scenarios/setup', () => lib)

import { GET as LIST } from '@controller/app/api/(controller)/controller/marketing/campaigns/scenarios/route'
import { GET, POST } from '@controller/app/api/(controller)/controller/marketing/campaigns/scenarios/[key]/route'
import { requireController } from '@/lib/controller-auth/gate'

const BASE = 'http://localhost/api/controller/marketing/campaigns/scenarios'
const ctx = (key: string) => ({ params: Promise.resolve({ key }) })
const post = (key: string, body: unknown) => POST(new NextRequest(`${BASE}/${key}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }), ctx(key))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireController).mockResolvedValue({ userId: 'a1', role: 'manager' } as any)
})

describe('marketing scenarios routes', () => {
  it('lists the scenarios to readers only', async () => {
    lib.listScenarios.mockResolvedValue([{ key: 'plan_unpaid' }])
    expect(await (await LIST(new NextRequest(BASE))).json()).toEqual({ scenarios: [{ key: 'plan_unpaid' }] })
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'marketing:read')
    vi.mocked(requireController).mockResolvedValue(NextResponse.json({ error: 'x' }, { status: 403 }))
    expect((await LIST(new NextRequest(BASE))).status).toBe(403)
  })

  it('shows who matches with another wait, and knows its own scenarios only', async () => {
    lib.scenarioPeople.mockResolvedValue({ after: 48, people: [] })
    expect(await (await GET(new NextRequest(`${BASE}/plan_unpaid?after=48`), ctx('plan_unpaid'))).json()).toEqual({ after: 48, people: [] })
    expect(lib.scenarioPeople).toHaveBeenCalledWith('plan_unpaid', '48')
    expect((await GET(new NextRequest(`${BASE}/everyone`), ctx('everyone'))).status).toBe(404)
  })

  it('sets one up for writers, with the actor', async () => {
    lib.setUpScenario.mockResolvedValue({ id: 'c1' })
    expect(await (await post('plan_unpaid', { after: 12 })).json()).toEqual({ campaign: { id: 'c1' } })
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'marketing:write')
    expect(lib.setUpScenario).toHaveBeenCalledWith('plan_unpaid', 12, 'a1')
    expect((await post('everyone', {})).status).toBe(404)
  })
})
