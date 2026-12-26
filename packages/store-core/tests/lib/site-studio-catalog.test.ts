import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({ ask: vi.fn(), budget: vi.fn(() => 0) }))
vi.mock('@/lib/site/studio/ai', () => ({
  askJson: m.ask,
  studioBudgetLeft: m.budget,
  orNull: () => null,
  listOf: (o: Record<string, unknown> | null, ...keys: string[]) => keys.map(k => o?.[k]).find(Array.isArray) ?? [],
  str: (v: unknown, max: number, fallback = '') => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : fallback),
  rng: () => {
    let s = 7
    return () => (s = (s * 16807) % 2147483647) / 2147483647
  },
  pick: <T,>(r: () => number, a: T[]) => a[Math.floor(r() * a.length)],
  shuffle: <T,>(_r: () => number, a: T[]) => [...a],
}))
vi.mock('@/lib/ai/stock', () => ({ pictureFor: vi.fn(), searchTerms: (s: string) => s }))

import { sampleCatalog } from '@/lib/site/studio/catalog'
import type { StudioBrief } from '@/lib/site/studio/types'

const brief = (over: Partial<StudioBrief> = {}) =>
  ({ storeName: 'Lumen', summary: 'Lamps for every room.', category: 'lamps', audience: 'home owners', priceTier: 'mid', vocabulary: ['Lamp', 'Shade'], voice: 'warm', seed: 7, artDirection: 'soft light', ...over }) as StudioBrief

beforeEach(() => {
  m.ask.mockReset()
  m.budget.mockReturnValue(0)
})

describe('sampleCatalog', () => {
  it('prices a store abroad in rupees too, so seeding and the preview convert once, with names of its country', async () => {
    const c = await sampleCatalog(brief({ country: 'DE' }))
    expect(c.products.length).toBeGreaterThan(0)
    // The rupee tier: mid starts at 499.
    for (const p of c.products) expect(p.price).toBeGreaterThanOrEqual(400)
    expect(c.reviews.map(r => r.author)).toContain('Anna S.')
  })

  it("asks for rupees abroad, said to be converted later, and India's prompt as it was", async () => {
    m.budget.mockReturnValue(100)
    m.ask.mockResolvedValue(null)
    await sampleCatalog(brief({ country: 'DE' }))
    await sampleCatalog(brief())
    const [abroad, india] = m.ask.mock.calls.map(c => String(c[0]))
    expect(abroad).toContain('a new online store in Germany')
    expect(abroad).toContain("prices in INR (Indian rupees: they are converted to the store's currency later) fitting the price tier")
    expect(abroad).toContain('a first name and initial usual in Germany')
    expect(india).toContain('a new Indian online store')
    expect(india).toContain('prices in INR fitting the price tier')
    expect(india).toContain('Indian first name and initial')
  })
})
