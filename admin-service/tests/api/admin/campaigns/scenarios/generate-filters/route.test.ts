import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn() }))
vi.mock('@/lib/shared/ai-client', () => ({
  aiChat: vi.fn(),
  AiClientError: class AiClientError extends Error {},
}))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: vi.fn() }))

import { POST } from '@admin/app/api/(admin)/admin/campaigns/scenarios/generate-filters/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { query } from '@/lib/shared/db'
import { aiChat, AiClientError } from '@/lib/shared/ai-client'
import { compileScenarioSpec } from '@/lib/campaigns/scenario-builder'
import { validateScenarioSql } from '@/lib/campaigns/sql-safety'
import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'
import { getStoreRegion } from '@/lib/region/store-region-server'

const ADMIN = { adminId: 'admin-1', role: 'admin', scopes: ['campaigns:write'] }
const req = (body: unknown) =>
  new NextRequest('http://localhost/api/admin/campaigns/scenarios/generate-filters', { method: 'POST', body: JSON.stringify(body) })
const ai = (payload: unknown) =>
  vi.mocked(aiChat).mockResolvedValue({ content: JSON.stringify(payload), provider: 'p', model: 'm', latencyMs: 1, fallbackUsed: false } as any)

const AI = {
  name: 'Lapsed Big Spenders',
  kind: 'Lapsed Big-Spenders',
  description: 'Spent ₹10k+ but no order in 90 days.',
  spec: {
    groups: [{ match: 'all', conditions: [
      { field: 'total_spent', num: { op: 'gte', n: 10000 } },
      { field: 'last_order', date: { op: 'more_than_ago', n: 90, unit: 'days' } },
      { field: 'bought_brand', ids: ["x'; DROP TABLE users; --"] },
      { field: 'run_sql', sql: 'DELETE FROM users' },
    ] }],
    products: { pick: 'bestsellers', limit: 20 },
  },
}

describe('POST /api/admin/campaigns/scenarios/generate-filters', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(hasScope).mockReturnValue(true)
    vi.mocked(query).mockResolvedValue({ rows: [] } as any)
    vi.mocked(getStoreRegion).mockResolvedValue(INDIA_REGION)
    ai(AI)
  })

  it('needs a signed-in admin with AI and campaigns:write', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValueOnce(null as any)
    expect((await POST(req({ prompt: 'x' }))).status).toBe(401)
    vi.mocked(hasScope).mockReturnValue(false)
    expect((await POST(req({ prompt: 'x' }))).status).toBe(403)
    expect(aiChat).not.toHaveBeenCalled()
  })

  it('needs a prompt of at most 2000 characters', async () => {
    expect((await POST(req({ prompt: '  ' }))).status).toBe(400)
    expect((await POST(req({ prompt: 'x'.repeat(2001) }))).status).toBe(400)
  })

  it('returns cleaned filters that compile to SQL the validator accepts', async () => {
    const res = await POST(req({ prompt: 'Big spenders who stopped buying, show bestsellers' }))
    expect(res.status).toBe(200)
    const j = await res.json()
    expect(j.kind).toBe('lapsed_big_spenders')
    const conditions = j.spec.groups[0].conditions
    expect(conditions.map((c: any) => c.field)).toEqual(['total_spent', 'last_order', 'bought_brand'])
    expect(conditions[2].ids).toEqual([])
    expect(j.spec.products.limit).toBe(8)
    expect(j.summary).toMatch(/spent at least ₹10,000/)
    const compiled = compileScenarioSpec(j.spec)
    expect(validateScenarioSql(compiled.sql, 'audience').ok).toBe(true)
    expect(validateScenarioSql(compiled.productSql!, 'products').ok).toBe(true)
    expect(compiled.sql).not.toMatch(/DROP|DELETE/)
    expect(vi.mocked(query).mock.calls[0][0]).toMatch(/'ai_filters'/)
  })

  it('tells the AI where the store is, and passes on what a store abroad has to leave out', async () => {
    const instruction = () => (vi.mocked(aiChat).mock.calls.at(-1)![0] as any).messages[0].content as string
    ai({ ...AI, note: 'x' })
    expect(await (await POST(req({ prompt: 'x' }))).json()).not.toHaveProperty('note')
    expect(instruction()).toMatch(/"pincodePrefix":"600"}  \(Indian state names in full\)/)
    expect(instruction()).toMatch(/\(rupees\)/)

    vi.mocked(getStoreRegion).mockResolvedValue({ country: 'DE', isIndia: false, ...defaultsForCountry('DE') } as any)
    ai({ ...AI, note: 'Bavaria was left out.', spec: { groups: [{ match: 'all', conditions: [
      { field: 'total_spent', num: { op: 'gte', n: 200 } },
      { field: 'location', city: 'Munich', postcodePrefix: '80 3' },
    ] }] } })
    const j = await (await POST(req({ prompt: 'Customers in Bavaria who spent over 200 euros' }))).json()
    expect(instruction()).toMatch(/The store is in Germany and its amounts are in EUR/)
    expect(instruction()).not.toMatch(/India|rupee|pincode|cod_/)
    expect(j.note).toBe('Bavaria was left out.')
    expect(j.summary).toContain('spent at least €200.00 and have an address in Munich, postcode 803')
  })

  it('answers 502 when the AI fails or sends no filters', async () => {
    vi.mocked(aiChat).mockRejectedValueOnce(new AiClientError('down', 'gateway'))
    expect((await POST(req({ prompt: 'x' }))).status).toBe(502)
    vi.mocked(aiChat).mockResolvedValueOnce({ content: 'not json' } as any)
    expect((await POST(req({ prompt: 'x' }))).status).toBe(502)
    ai({ name: 'x' })
    expect((await POST(req({ prompt: 'x' }))).status).toBe(502)
  })
})
