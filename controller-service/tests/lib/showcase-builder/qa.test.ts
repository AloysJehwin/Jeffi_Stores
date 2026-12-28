// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

// The checks before a Showcase is sent: a number the site holds twice is kept once, and words not in the site's
// language are reported for the words pass.

const m = vi.hoisted(() => ({ query: vi.fn(), saveStudioPage: vi.fn(), updateStudioSession: vi.fn() }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ query: m.query }) }))
vi.mock('@/lib/site/critique', () => ({ critiquePage: async () => [], fixPage: async (doc: unknown) => ({ doc, fixed: 0 }) }))
vi.mock('@controller/lib/site-studio/sessions', () => ({ saveStudioPage: m.saveStudioPage, updateStudioSession: m.updateStudioSession }))
vi.mock('@controller/lib/showcase-builder/words', () => ({ wordSections: () => [] }))

import { qaShowcasePage } from '@controller/lib/showcase-builder/qa'

const session = (language?: string) => ({ id: 'sess-1', brief: { storeName: 'Lens & Light', ...(language ? { language } : {}) }, pages: { 'showcase:home': { order: [], blocks: {} } } }) as never
const site = (stats: { value: string; label: string }[], tagline = 'Wedding photos') => ({ id: 'site-1', business: { name: 'Lens & Light', tagline }, content: { services: [], work: [], reviews: [], stats, faqs: [] } }) as never

beforeEach(() => {
  vi.clearAllMocks()
  m.query.mockResolvedValue({ rowCount: 1 })
})

describe('qaShowcasePage', () => {
  it('keeps a number the site holds twice once, only where the numbers are still as read', async () => {
    const stats = [{ value: '15+', label: 'Years in business' }, { value: '15 +', label: 'years of trust' }, { value: '500+', label: 'Weddings' }]
    const r = await qaShowcasePage(session(), site(stats))
    expect(r?.report).toMatchObject({ found: 1, fixed: 1 })
    const [sql, args] = m.query.mock.calls[0]
    expect(sql).toMatch(/WHERE id = \$1 AND content->'stats' = \$3::jsonb/)
    expect(JSON.parse(args[1]).map((s: { label: string }) => s.label)).toEqual(['Years in business', 'Weddings'])
  })

  it('changes nothing when each number is there once', async () => {
    const r = await qaShowcasePage(session(), site([{ value: '15+', label: 'Years' }, { value: '500+', label: 'Weddings' }]))
    expect(r?.report).toMatchObject({ found: 0, fixed: 0 })
    expect(m.query).not.toHaveBeenCalled()
  })

  it('reports the site’s texts not in its language', async () => {
    const r = await qaShowcasePage(session('ta'), site([], 'Wedding photos that last'))
    expect(r?.report.left[0]).toMatch(/^1 text\(s\) not in Tamil: "Wedding photos that last"/)
    expect(r?.report.found).toBe(1)
  })
})
