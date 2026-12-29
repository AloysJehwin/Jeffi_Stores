import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/controller-auth/gate', () => ({ requireController: vi.fn() }))
vi.mock('@controller/lib/outreach/import', () => ({ ImportError: class ImportError extends Error {} }))
vi.mock('@controller/lib/ecom-campaigns/segments', () => ({ RuleError: class RuleError extends Error {} }))
vi.mock('@controller/lib/ecom-campaigns/campaigns', () => ({ CampaignError: class CampaignError extends Error {} }))
const lib = vi.hoisted(() => ({ listScenarios: vi.fn(), scenarioPeople: vi.fn(), setUpScenario: vi.fn() }))
vi.mock('@controller/lib/ecom-campaigns/scenarios/setup', () => lib)
const pause = vi.hoisted(() => ({ pauseDays: vi.fn(async () => 3), setPauseDays: vi.fn() }))
vi.mock('@controller/lib/ecom-campaigns/pause', () => pause)

import { GET as READ_PAUSE, POST as SET_PAUSE } from '@controller/app/api/(controller)/controller/marketing/campaigns/pause/route'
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

  it('reads and sets the pause between two messages, in whole days within its limits', async () => {
    const url = 'http://localhost/api/controller/marketing/campaigns/pause'
    const set = (days: unknown) => SET_PAUSE(new NextRequest(url, { method: 'POST', body: JSON.stringify({ days }), headers: { 'content-type': 'application/json' } }))
    vi.mocked(requireController).mockResolvedValue({ userId: 'a1', email: 'mira@jeffi.test', role: 'manager' } as any)
    expect(await (await READ_PAUSE(new NextRequest(url))).json()).toEqual({ days: 3 })
    for (const days of [0, 31, 2.5, '5', undefined]) expect((await set(days)).status).toBe(400)
    expect(pause.setPauseDays).not.toHaveBeenCalled()
    expect(await (await set(5)).json()).toEqual({ days: 5 })
    expect(pause.setPauseDays).toHaveBeenCalledWith(5, 'mira@jeffi.test')
    expect(requireController).toHaveBeenLastCalledWith(expect.anything(), 'marketing:write')
  })

  it('sets one up for writers, with the actor', async () => {
    lib.setUpScenario.mockResolvedValue({ id: 'c1' })
    expect(await (await post('plan_unpaid', { after: 12 })).json()).toEqual({ campaign: { id: 'c1' } })
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'marketing:write')
    expect(lib.setUpScenario).toHaveBeenCalledWith('plan_unpaid', 12, 'a1')
    expect((await post('everyone', {})).status).toBe(404)
  })
})
