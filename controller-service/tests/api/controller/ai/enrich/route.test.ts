import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/controller-auth/gate', () => ({ requireController: vi.fn() }))
vi.mock('@/lib/ai/enrich-field', async orig => ({ ...(await orig<any>()), enrichField: vi.fn(async () => 'Sharper copy') }))
const gate = vi.hoisted(() => ({ refuse: vi.fn(async (_t?: string | null): Promise<Response | null> => null), status: vi.fn(async (_t?: string | null) => Response.json({ enabled: true })) }))
vi.mock('@/lib/ai/enrichment-gate', () => ({ refuseWhenEnrichmentOff: gate.refuse, enrichmentStatus: gate.status }))

import { GET, POST } from '@controller/app/api/(controller)/controller/ai/enrich/route'
import { requireController } from '@/lib/controller-auth/gate'
import { enrichField } from '@/lib/ai/enrich-field'

const post = (area: string | null, body: unknown = { fieldLabel: 'Headline', value: 'sell online', format: 'plain' }) =>
  POST(
    new NextRequest(`http://localhost/api/controller/ai/enrich${area ? `?area=${area}` : ''}`, {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'content-type': 'application/json' },
    })
  )

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireController).mockResolvedValue({ userId: 'u1', role: 'support' } as any)
})

describe('controller/ai/enrich', () => {
  it('needs a controller sign-in', async () => {
    vi.mocked(requireController).mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 401 }))
    expect((await post('support')).status).toBe(401)
  })

  it("needs the area's write scope", async () => {
    expect((await post('marketing')).status).toBe(403)
    expect((await post(null)).status).toBe(400)
    expect((await post('nowhere')).status).toBe(400)
    expect(enrichField).not.toHaveBeenCalled()
  })

  it('rewrites the field in the voice of its area', async () => {
    const res = await post('support')
    expect(res.status).toBe(200)
    expect((await res.json()).result).toBe('Sharper copy')
    const input = vi.mocked(enrichField).mock.calls[0][0]
    expect(input.store).toMatch(/support team/)
    expect(input).toMatchObject({ fieldLabel: 'Headline', value: 'sell online' })
  })

  it('reports an AI failure', async () => {
    vi.mocked(enrichField).mockRejectedValue(Object.assign(new Error('AI down'), { status: 502 }))
    const res = await post('support')
    expect(res.status).toBe(502)
    expect((await res.json()).error).toBe('AI down')
  })
})

describe('controller/ai/enrich and the AI enrichment switch', () => {
  it('refuses with 403 before any AI work when the switch is off', async () => {
    gate.refuse.mockResolvedValueOnce(Response.json({ error: 'off', code: 'enrichment_off' }, { status: 403 }))
    const res = await post('support')
    expect(res.status).toBe(403)
    expect((await res.json()).code).toBe('enrichment_off')
    expect(enrichField).not.toHaveBeenCalled()
  })

  it('GET reports the switch to a signed-in controller user', async () => {
    const res = await GET(new NextRequest('http://localhost/api/controller/ai/enrich'))
    expect(await res.json()).toEqual({ enabled: true })
    vi.mocked(requireController).mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 401 }))
    expect((await GET(new NextRequest('http://localhost/api/controller/ai/enrich'))).status).toBe(401)
  })
})
